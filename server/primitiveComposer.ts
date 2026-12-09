import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import type {
  DeclarativeTransformRule,
  SolverFile,
  StoredPrimitiveRecord,
} from '../src/types/automind.ts';
import { isTestFile } from './assignmentSandbox.ts';
import { workspaceStore } from './workspaceStore.ts';

export interface ExecutablePrimitive {
  id: string;
  name: string;
  kind: 'builtin' | 'discovered' | 'composed';
  level: 1 | 2 | 3 | 4 | 5;
  tags: string[];
  description: string;
  constituentIds: string[];
  matches: (errorText: string, files: SolverFile[]) => boolean;
  apply: (
    files: SolverFile[],
    errorText: string
  ) => Array<{ path: string; content: string; rationale: string }>;
}

interface PrimitiveRegistryFile {
  version: number;
  updatedAt: string;
  primitives: StoredPrimitiveRecord[];
}

function safeRegex(pattern: string, flags = 'i'): RegExp | null {
  try {
    if (!pattern || pattern.length > 260) return null;
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

export function applyDeclarativeRule(
  rule: DeclarativeTransformRule,
  files: SolverFile[]
): Array<{ path: string; content: string; rationale: string }> {
  const fileRe = safeRegex(rule.filePattern, 'i');
  if (!fileRe) return [];
  const updates: Array<{ path: string; content: string; rationale: string }> = [];

  for (const file of files) {
    if (isTestFile(file.path, file.content)) continue;
    if (!fileRe.test(file.path)) continue;

    if (rule.kind === 'regex-replace' && rule.matchPattern && typeof rule.replacement === 'string') {
      const matchRe = safeRegex(rule.matchPattern, 'gm');
      if (!matchRe) continue;
      if (matchRe.test(file.content)) {
        const next = file.content.replace(matchRe, rule.replacement);
        if (next !== file.content) {
          updates.push({ path: file.path, content: next, rationale: rule.rationale });
        }
      }
    } else if (rule.kind === 'ensure-export' && rule.symbolName) {
      const sym = rule.symbolName.replace(/[^A-Za-z0-9_$]/g, '');
      if (!sym) continue;
      const declRe = new RegExp(
        `^(\\s*)(?!export\\s+)((?:async\\s+)?(?:function|const|let|class|interface|type)\\s+${sym}\\b)`,
        'm'
      );
      if (declRe.test(file.content)) {
        const next = file.content.replace(declRe, '$1export $2');
        if (next !== file.content) {
          updates.push({ path: file.path, content: next, rationale: rule.rationale });
        }
      }
    } else if (rule.kind === 'append-helper' && typeof rule.replacement === 'string') {
      if (!file.content.includes(rule.replacement.trim().slice(0, 48))) {
        const sep = file.content.endsWith('\n') ? '\n' : '\n\n';
        updates.push({
          path: file.path,
          content: `${file.content}${sep}${rule.replacement}\n`,
          rationale: rule.rationale,
        });
      }
    }
  }

  return updates;
}

class PrimitiveComposerRegistry {
  private records: StoredPrimitiveRecord[] = [];
  private loaded = false;

  private getRegistryPath(): string {
    return path.join(workspaceStore.getDataDir(), 'primitives.json');
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    const regPath = this.getRegistryPath();
    if (!fsSync.existsSync(regPath)) return;
    try {
      const raw = fsSync.readFileSync(regPath, 'utf8');
      const parsed = JSON.parse(raw) as PrimitiveRegistryFile;
      if (Array.isArray(parsed.primitives)) {
        this.records = parsed.primitives;
      }
    } catch {
      this.records = [];
    }
  }

  private async persist(): Promise<void> {
    const regPath = this.getRegistryPath();
    await fs.mkdir(path.dirname(regPath), { recursive: true });
    const tmp = `${regPath}.${crypto.randomBytes(5).toString('hex')}.tmp`;
    const payload: PrimitiveRegistryFile = {
      version: 1,
      updatedAt: new Date().toISOString(),
      primitives: this.records,
    };
    await fs.writeFile(tmp, JSON.stringify(payload, null, 2), 'utf8');
    await fs.rename(tmp, regPath);
  }

  listStoredPrimitives(): StoredPrimitiveRecord[] {
    this.ensureLoaded();
    return this.records.map((r) => ({ ...r }));
  }

  /**
   * Builds executable wrappers for all retained discovered & composed primitives
   * so the headless solver can invoke them directly alongside built-ins while keeping
   * composed capabilities explicitly distinct from their constituent primitives.
   */
  getExecutablePrimitives(builtins: ExecutablePrimitive[]): ExecutablePrimitive[] {
    this.ensureLoaded();
    const byId = new Map<string, ExecutablePrimitive>();
    for (const b of builtins) byId.set(b.id, b);

    const dynamicExecs: ExecutablePrimitive[] = [];

    // First register discovered atomic primitives
    for (const rec of this.records.filter((r) => r.kind === 'discovered' && r.rule)) {
      const rule = rec.rule!;
      const triggerRe = safeRegex(rule.triggerPattern, 'i');
      const exec: ExecutablePrimitive = {
        id: rec.id,
        name: rec.name,
        kind: 'discovered',
        level: rec.level,
        tags: rec.tags,
        description: rec.description,
        constituentIds: [],
        matches: (errorText, files) => {
          if (triggerRe && !triggerRe.test(errorText)) return false;
          return applyDeclarativeRule(rule, files).length > 0;
        },
        apply: (files) => applyDeclarativeRule(rule, files),
      };
      byId.set(exec.id, exec);
      dynamicExecs.push(exec);
    }

    // Then register composed capabilities (strictly distinguished from constituents)
    for (const rec of this.records.filter((r) => r.kind === 'composed' && r.constituentIds.length >= 2)) {
      const constituents = rec.constituentIds
        .map((id) => byId.get(id))
        .filter((p): p is ExecutablePrimitive => Boolean(p));
      if (constituents.length < 2) continue;

      const exec: ExecutablePrimitive = {
        id: rec.id,
        name: rec.name,
        kind: 'composed',
        level: rec.level,
        tags: rec.tags,
        description: rec.description,
        constituentIds: [...rec.constituentIds],
        matches: (errorText, files) =>
          constituents.some((c) => c.matches(errorText, files)),
        apply: (files, errorText) => {
          const working = files.map((f) => ({ ...f }));
          const changedMap = new Map<string, { content: string; rationales: string[] }>();

          for (const step of constituents) {
            const stepUpdates = step.apply(working, errorText);
            for (const u of stepUpdates) {
              const idx = working.findIndex((f) => f.path === u.path);
              if (idx !== -1) {
                working[idx] = { ...working[idx], content: u.content };
              } else {
                working.push({ path: u.path, content: u.content });
              }
              const prev = changedMap.get(u.path);
              changedMap.set(u.path, {
                content: u.content,
                rationales: [...(prev?.rationales || []), `[${step.id}] ${u.rationale}`],
              });
            }
          }

          return Array.from(changedMap.entries()).map(([p, info]) => ({
            path: p,
            content: info.content,
            rationale: `Composed(${rec.constituentIds.join(' + ')}): ${info.rationales.join('; ')}`,
          }));
        },
      };
      byId.set(exec.id, exec);
      dynamicExecs.push(exec);
    }

    return dynamicExecs;
  }

  /**
   * Native Zero-LLM Primitive Discovery:
   * Inspects live test / compiler failure evidence + source files and synthesizes
   * candidate declarative executable primitives to break past the 11 built-in ceiling.
   * Each candidate is later tested in the isolated sandbox and ONLY retained if verified.
   */
  proposeCandidatePrimitives(
    errorText: string,
    files: SolverFile[]
  ): Array<{
    name: string;
    tags: string[];
    description: string;
    rule: DeclarativeTransformRule;
  }> {
    const candidates: Array<{
      name: string;
      tags: string[];
      description: string;
      rule: DeclarativeTransformRule;
    }> = [];

    const sourceFiles = files.filter(
      (f) => !isTestFile(f.path, f.content) && /\.(ts|tsx|js|mjs|cjs)$/i.test(f.path)
    );

    // Discovery Family A: Missing named function/export called by a test (TypeError / ReferenceError / SyntaxError export)
    const missingFnMatch =
      errorText.match(/(?:TypeError|ReferenceError):\s+([A-Za-z_$][A-Za-z0-9_$]*)\s+is not (?:a function|defined)/i) ||
      errorText.match(/Cannot find name ['"]([A-Za-z_$][A-Za-z0-9_$]*)['"]/i);
    if (missingFnMatch?.[1]) {
      const sym = missingFnMatch[1];
      // Check if an unexported helper exists first
      const unexportedExists = sourceFiles.some((f) =>
        new RegExp(`^\\s*(?!export\\s+)(?:async\\s+)?(?:function|const|class)\\s+${sym}\\b`, 'm').test(f.content)
      );
      if (unexportedExists) {
        candidates.push({
          name: `Discovered Export Promoter (${sym})`,
          tags: ['discovered', 'exports', sym.toLowerCase()],
          description: `Automatically promotes local symbol "${sym}" to a named module export.`,
          rule: {
            kind: 'ensure-export',
            filePattern: '\\.(ts|tsx|js|mjs)$',
            triggerPattern: sym,
            symbolName: sym,
            rationale: `Discovered missing export for "${sym}".`,
          },
        });
      }
    }

    // Discovery Family B: Boolean / comparison inversion from AssertionError (strictEqual true/false or > / < or >= / <=)
    const boolFlip =
      /AssertionError|strictEqual|Expected values to be strictly/i.test(errorText) &&
      /(actual:\s*false[\s\S]{0,80}expected:\s*true|actual:\s*true[\s\S]{0,80}expected:\s*false|expected:\s*true[\s\S]{0,80}actual:\s*false|expected:\s*false[\s\S]{0,80}actual:\s*true|false\s*!==\s*true|true\s*!==\s*false)/i.test(
        errorText
      );
    if (boolFlip) {
      for (const f of sourceFiles) {
        if (/\breturn\s+([a-zA-Z0-9_.()]+)\s*<\s*([a-zA-Z0-9_.()]+)\s*;/.test(f.content)) {
          candidates.push({
            name: 'Discovered Comparison Boundary (< to <=)',
            tags: ['discovered', 'boundary', 'comparison'],
            description: 'Relaxed strict less-than boundary return (<) to inclusive (<=) when assertion failed on boundary.',
            rule: {
              kind: 'regex-replace',
              filePattern: '\\.(ts|tsx|js|mjs)$',
              triggerPattern: 'AssertionError|strictEqual',
              matchPattern: '\\breturn\\s+([a-zA-Z0-9_.()]+)\\s*<\\s*([a-zA-Z0-9_.()]+)\\s*;',
              replacement: 'return $1 <= $2;',
              rationale: 'Adjusted strict < comparison to <= to satisfy boundary assertion.',
            },
          });
        }
        if (/\breturn\s+([a-zA-Z0-9_.()]+)\s*>\s*([a-zA-Z0-9_.()]+)\s*;/.test(f.content)) {
          candidates.push({
            name: 'Discovered Comparison Boundary (> to >=)',
            tags: ['discovered', 'boundary', 'comparison'],
            description: 'Relaxed strict greater-than boundary return (>) to inclusive (>=) when assertion failed on boundary.',
            rule: {
              kind: 'regex-replace',
              filePattern: '\\.(ts|tsx|js|mjs)$',
              triggerPattern: 'AssertionError|strictEqual',
              matchPattern: '\\breturn\\s+([a-zA-Z0-9_.()]+)\\s*>\\s*([a-zA-Z0-9_.()]+)\\s*;',
              replacement: 'return $1 >= $2;',
              rationale: 'Adjusted strict > comparison to >= to satisfy boundary assertion.',
            },
          });
        }
      }
    }

    // Discovery Family C: Numeric AssertionError (supports both TAP expected->actual and spec actual->expected)
    const actualThenExpected = errorText.match(
      /(?:actual|received)[:\s]+(-?\d+(?:\.\d+)?)[\s\S]{0,80}?(?:expected)[:\s]+(-?\d+(?:\.\d+)?)/i
    );
    const expectedThenActual = !actualThenExpected
      ? errorText.match(
          /(?:expected)[:\s]+(-?\d+(?:\.\d+)?)[\s\S]{0,80}?(?:actual|received)[:\s]+(-?\d+(?:\.\d+)?)/i
        )
      : null;
    const inlineInequality =
      !actualThenExpected && !expectedThenActual
        ? errorText.match(/\b(-?\d+(?:\.\d+)?)\s*!==\s*(-?\d+(?:\.\d+)?)\b/)
        : null;
    const numericPair = actualThenExpected
      ? { actual: Number(actualThenExpected[1]), expected: Number(actualThenExpected[2]) }
      : expectedThenActual
      ? { actual: Number(expectedThenActual[2]), expected: Number(expectedThenActual[1]) }
      : inlineInequality
      ? { actual: Number(inlineInequality[1]), expected: Number(inlineInequality[2]) }
      : null;
    if (numericPair) {
      const { actual, expected } = numericPair;
      if (Number.isFinite(actual) && Number.isFinite(expected) && actual !== expected) {
        if (actual === -expected) {
          candidates.push({
            name: 'Discovered Sign Inversion Repair',
            tags: ['discovered', 'arithmetic', 'sign'],
            description: 'Corrects inverted sign in return subtraction expression when actual === -expected.',
            rule: {
              kind: 'regex-replace',
              filePattern: '\\.(ts|tsx|js|mjs)$',
              triggerPattern: 'AssertionError|strictEqual',
              matchPattern: '\\breturn\\s+([a-zA-Z0-9_]+)\\s*-\\s*([a-zA-Z0-9_]+)\\s*;',
              replacement: 'return $2 - $1;',
              rationale: 'Swapped subtraction operand order to resolve exact sign inversion.',
            },
          });
        }
        if (expected === actual + 1) {
          candidates.push({
            name: 'Discovered Off-By-One Loop/Index Repair (+1)',
            tags: ['discovered', 'off-by-one', 'boundary'],
            description: 'Corrects off-by-one loop bound (< length - 1 -> < length) when output is short by 1.',
            rule: {
              kind: 'regex-replace',
              filePattern: '\\.(ts|tsx|js|mjs)$',
              triggerPattern: 'AssertionError|strictEqual',
              matchPattern: '<\\s*([a-zA-Z0-9_.]+)\\.length\\s*-\\s*1',
              replacement: '< $1.length',
              rationale: 'Fixed off-by-one loop termination bound.',
            },
          });
        }
        // Check if source uses `-` where `+` produces expected, or `+` where `*` produces expected
        for (const f of sourceFiles) {
          if (/\breturn\s+([a-zA-Z0-9_]+)\s*-\s*([a-zA-Z0-9_]+)\s*;/.test(f.content) && expected > actual) {
            candidates.push({
              name: 'Discovered Arithmetic Operator Repair (- to +)',
              tags: ['discovered', 'arithmetic', 'operator'],
              description: 'Repairs subtraction operator (-) to addition (+) when numeric assertion fails.',
              rule: {
                kind: 'regex-replace',
                filePattern: '\\.(ts|tsx|js|mjs)$',
                triggerPattern: 'AssertionError|strictEqual',
                matchPattern: '\\breturn\\s+([a-zA-Z0-9_]+)\\s*-\\s*([a-zA-Z0-9_]+)\\s*;',
                replacement: 'return $1 + $2;',
                rationale: 'Changed subtraction operator to addition based on assertion evidence.',
              },
            });
          }
          if (/\breturn\s+([a-zA-Z0-9_]+)\s*\+\s*([a-zA-Z0-9_]+)\s*;/.test(f.content) && expected > actual) {
            candidates.push({
              name: 'Discovered Arithmetic Operator Repair (+ to *)',
              tags: ['discovered', 'arithmetic', 'operator'],
              description: 'Repairs addition operator (+) to multiplication (*) when numeric assertion fails.',
              rule: {
                kind: 'regex-replace',
                filePattern: '\\.(ts|tsx|js|mjs)$',
                triggerPattern: 'AssertionError|strictEqual',
                matchPattern: '\\breturn\\s+([a-zA-Z0-9_]+)\\s*\\+\\s*([a-zA-Z0-9_]+)\\s*;',
                replacement: 'return $1 * $2;',
                rationale: 'Changed addition operator to multiplication based on assertion evidence.',
              },
            });
          }
        }
      }
    }

    // Discovery Family D: Null / Undefined property access TypeError (optional chaining guard)
    const nullPropMatch = errorText.match(
      /Cannot read propert(?:y|ies) (?:of (?:undefined|null)|['"]([A-Za-z0-9_$]+)['"] of (?:undefined|null)).*?(?:reading ['"]([A-Za-z0-9_$]+)['"])?/i
    );
    if (nullPropMatch) {
      const prop = nullPropMatch[2] || nullPropMatch[1];
      if (prop) {
        candidates.push({
          name: `Discovered Null-Safe Access Guard (.${prop})`,
          tags: ['discovered', 'null-safety', 'runtime'],
          description: `Guards nullable property dereference ".${prop}" using optional chaining "?.${prop}".`,
          rule: {
            kind: 'regex-replace',
            filePattern: '\\.(ts|tsx|js|mjs)$',
            triggerPattern: 'Cannot read propert',
            matchPattern: `([a-zA-Z0-9_\\])])\\.${prop}\\b`,
            replacement: `$1?.${prop}`,
            rationale: `Guarded unsafe .${prop} access with optional chaining.`,
          },
        });
      }
    }

    // Discovery Family E: Case sensitivity / whitespace trim mismatch in string AssertionError
    if (/AssertionError|strictEqual/i.test(errorText)) {
      const hasTrimIssue = sourceFiles.some(
        (f) => /\.split\(/.test(f.content) && !/\.trim\(\)/.test(f.content)
      );
      if (hasTrimIssue) {
        candidates.push({
          name: 'Discovered String Trim Normalizer',
          tags: ['discovered', 'string', 'whitespace'],
          description: 'Applies .trim() before .split() to eliminate leading/trailing whitespace assertion mismatches.',
          rule: {
            kind: 'regex-replace',
            filePattern: '\\.(ts|tsx|js|mjs)$',
            triggerPattern: 'AssertionError|deepStrictEqual|strictEqual',
            matchPattern: '([a-zA-Z0-9_]+)\\.split\\(',
            replacement: '$1.trim().split(',
            rationale: 'Normalized whitespace with .trim() before splitting string input.',
          },
        });
      }
    }

    // Deduplicate by name
    const seen = new Set<string>();
    return candidates.filter((c) => {
      if (seen.has(c.name)) return false;
      seen.add(c.name);
      return true;
    });
  }

  async retainDiscoveredPrimitive(input: {
    name: string;
    tags: string[];
    description: string;
    rule: DeclarativeTransformRule;
    failureSignature: string;
    verificationCommand: string;
    workspaceId?: string;
  }): Promise<StoredPrimitiveRecord> {
    this.ensureLoaded();
    const now = new Date().toISOString();
    const existing = this.records.find(
      (r) =>
        r.kind === 'discovered' &&
        r.rule?.kind === input.rule.kind &&
        r.rule?.matchPattern === input.rule.matchPattern &&
        r.rule?.replacement === input.rule.replacement &&
        r.rule?.symbolName === input.rule.symbolName
    );
    if (existing) {
      existing.provenance.verifiedCount += 1;
      existing.provenance.lastVerifiedAt = now;
      await this.persist();
      return { ...existing };
    }

    const record: StoredPrimitiveRecord = {
      id: `disc_${crypto.randomBytes(4).toString('hex')}`,
      name: input.name,
      kind: 'discovered',
      level: 5,
      tags: Array.from(new Set(['discovered', ...input.tags])).slice(0, 6),
      description: input.description,
      constituentIds: [],
      rule: input.rule,
      provenance: {
        createdAt: now,
        lastVerifiedAt: now,
        verifiedCount: 1,
        failureSignature: input.failureSignature.slice(0, 240),
        verificationCommand: input.verificationCommand,
        workspaceId: input.workspaceId,
      },
    };

    this.records.push(record);
    await this.persist();
    return { ...record };
  }

  async retainComposedCapability(input: {
    constituentIds: string[];
    constituentNames: string[];
    tags: string[];
    failureSignature: string;
    verificationCommand: string;
    customName?: string;
    workspaceId?: string;
  }): Promise<StoredPrimitiveRecord> {
    this.ensureLoaded();
    const uniqueConstituents = Array.from(new Set(input.constituentIds));
    if (uniqueConstituents.length < 2) {
      throw new Error('A composed capability must combine at least 2 distinct constituent primitives.');
    }

    const signatureKey = uniqueConstituents.join('+');
    const now = new Date().toISOString();
    const existing = this.records.find(
      (r) => r.kind === 'composed' && r.constituentIds.join('+') === signatureKey
    );
    if (existing) {
      existing.provenance.verifiedCount += 1;
      existing.provenance.lastVerifiedAt = now;
      await this.persist();
      return { ...existing };
    }

    const record: StoredPrimitiveRecord = {
      id: `comp_${crypto.randomBytes(4).toString('hex')}`,
      name:
        input.customName?.trim() ||
        `Composed: ${input.constituentNames.slice(0, 3).join(' + ')}`,
      kind: 'composed',
      level: 4,
      tags: Array.from(new Set(['composed', ...input.tags])).slice(0, 6),
      description: `Verified composed capability combining [${uniqueConstituents.join(' -> ')}] while keeping constituents distinct.`,
      constituentIds: uniqueConstituents,
      provenance: {
        createdAt: now,
        lastVerifiedAt: now,
        verifiedCount: 1,
        failureSignature: input.failureSignature.slice(0, 240),
        verificationCommand: input.verificationCommand,
        workspaceId: input.workspaceId,
      },
    };

    this.records.push(record);
    await this.persist();
    return { ...record };
  }
}

export const primitiveComposer = new PrimitiveComposerRegistry();
