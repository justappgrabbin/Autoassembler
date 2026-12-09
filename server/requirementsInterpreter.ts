import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import type {
  InterpretedRequirement,
  SolverFile,
  WorkspaceRequirementsState,
} from '../src/types/automind.ts';
import {
  createIsolatedSandbox,
  inspectWorkspaceFiles,
  verifySandboxWorkspace,
} from './assignmentSandbox.ts';
import { workspaceStore } from './workspaceStore.ts';

const WORKSPACE_ID_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;

const CAPABILITY_SYNONYMS: Record<string, string[]> = {
  ingest: ['ingest', 'import', 'load', 'upload', 'fetch', 'grab', 'read', 'receive', 'intake', 'parse'],
  analyze: ['analyze', 'analyse', 'inspect', 'audit', 'scan', 'detect', 'profile', 'diagnose', 'evaluate', 'dependency'],
  organize: ['organize', 'organise', 'sort', 'group', 'categorize', 'classify', 'plan', 'structure', 'layout', 'index'],
  mount: ['mount', 'assemble', 'register', 'attach', 'bind', 'boot', 'load', 'embed', 'connect', 'wire'],
  translate: ['translate', 'localize', 'i18n', 'english', 'language', 'convert'],
  repair: ['repair', 'fix', 'heal', 'correct', 'patch', 'resolve', 'debug'],
  verify: ['verify', 'test', 'check', 'assert', 'validate', 'prove', 'compile', 'regression'],
  merge: ['merge', 'combine', 'unify', 'integrate', 'fuse', 'consolidate'],
  build: ['build', 'compile', 'bundle', 'package', 'emit', 'generate', 'create'],
  delegate: ['delegate', 'distribute', 'assign', 'outsource', 'dispatch', 'schedule', 'route'],
  search: ['search', 'query', 'find', 'filter', 'lookup', 'discover'],
  store: ['store', 'save', 'persist', 'cache', 'archive', 'backup', 'export'],
  undo: ['undo', 'redo', 'rollback', 'revert', 'restore', 'history'],
};

function sanitizeWorkspaceId(workspaceId: string): string {
  const clean = String(workspaceId || '').trim();
  if (!WORKSPACE_ID_REGEX.test(clean)) {
    throw new Error(`Invalid workspace ID: "${workspaceId}"`);
  }
  return clean;
}

function expandKeywords(verb: string, phrase: string): string[] {
  const baseWords = phrase
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'that', 'can', 'must', 'should', 'into', 'from', 'all', 'app', 'apps', 'application', 'applications', 'system'].includes(w));

  const syns = CAPABILITY_SYNONYMS[verb.toLowerCase()] || [verb.toLowerCase()];
  return Array.from(new Set([verb.toLowerCase(), ...syns, ...baseWords])).slice(0, 14);
}

/**
 * Zero-LLM deterministic requirements extractor:
 * Splits natural-language requests, action lists ("ingest, analyze, organize and mount applications"),
 * and numbered/bulleted checklists into distinct, individually verifiable functional requirements.
 */
export function interpretRequestToRequirements(requestText: string): InterpretedRequirement[] {
  const raw = (requestText || '').trim();
  if (!raw) return [];

  const extracted: Array<{ verb: string; capability: string; description: string }> = [];
  const seenKey = new Set<string>();

  const addReq = (verb: string, capability: string, description: string) => {
    const cleanVerb = verb.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'implement';
    const cleanCap = capability.trim().replace(/[.;,]+$/, '');
    if (!cleanCap || cleanCap.length < 3) return;
    const key = `${cleanVerb}:${cleanCap.toLowerCase().slice(0, 48)}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    extracted.push({
      verb: cleanVerb,
      capability: cleanCap,
      description: description.trim(),
    });
  };

  // Pattern 1: Explicit numbered or bulleted checklist lines
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const numberedLines = lines.filter((l) => /^(?:\d+[.)]|[-*•]|step\s+\d+[:.)]?)\s+/i.test(l));

  if (numberedLines.length >= 2) {
    for (const line of numberedLines) {
      const stripped = line.replace(/^(?:\d+[.)]|[-*•]|step\s+\d+[:.)]?)\s+/i, '').trim();
      const firstWord = stripped.split(/\s+/)[0]?.toLowerCase() || 'execute';
      addReq(firstWord, stripped, `Verify operational behavior for: ${stripped}`);
    }
  } else {
    // Pattern 2: Compound verb list like "can ingest, analyze, organize and mount applications"
    const verbListMatch = raw.match(
      /(?:can|must|should|to|that)\s+([a-z][a-z-]*(?:\s*,\s*[a-z][a-z-]*)+(?:\s*,?\s*and\s+[a-z][a-z-]*))\s+([^.!?\n]+)/i
    );
    if (verbListMatch) {
      const verbListRaw = verbListMatch[1];
      const objectTarget = verbListMatch[2].trim().replace(/[.;]+$/, '');
      const verbs = verbListRaw
        .split(/\s*,\s*|\s+and\s+/i)
        .map((v) => v.trim().toLowerCase())
        .filter((v) => v.length >= 3);
      for (const v of verbs) {
        addReq(
          v,
          `${v} ${objectTarget}`,
          `Individually verify that the system can ${v} ${objectTarget} with working executable code and passing tests.`
        );
      }
    }

    // Pattern 3: Clause splitting by sentences / "and" / ";"
    const clauses = raw
      .split(/(?:[.!?\n;]+|\s+(?:and also|as well as|plus)\s+)/i)
      .map((c) => c.trim())
      .filter((c) => c.length >= 8);

    if (extracted.length === 0) {
      for (const clause of clauses) {
        // Check if clause mentions multiple known capability verbs
        const foundVerbs = Object.keys(CAPABILITY_SYNONYMS).filter((v) =>
          new RegExp(`\\b${v}(?:s|ed|ing)?\\b`, 'i').test(clause)
        );
        if (foundVerbs.length >= 2) {
          for (const v of foundVerbs) {
            addReq(v, `${v} (${clause.slice(0, 64)})`, `Verify "${v}" capability required by: ${clause}`);
          }
        } else {
          const verb = foundVerbs[0] || clause.split(/\s+/)[0]?.toLowerCase() || 'deliver';
          addReq(verb, clause.slice(0, 96), `Verify functional requirement: ${clause}`);
        }
      }
    }
  }

  return extracted.map((item, idx) => ({
    id: `req_${idx + 1}_${crypto.createHash('sha1').update(`${item.verb}:${item.capability}`).digest('hex').slice(0, 6)}`,
    verb: item.verb,
    capability: item.capability,
    description: item.description,
    keywords: expandKeywords(item.verb, item.capability),
    status: 'pending',
    previouslyAccepted: false,
    evidence: 'Awaiting independent executable verification.',
    matchedFiles: [],
    matchedSymbols: [],
  }));
}

class RequirementsInterpreterStore {
  private getReqPath(workspaceId: string): string {
    const safe = sanitizeWorkspaceId(workspaceId);
    return path.join(workspaceStore.getDataDir(), 'requirements', `${safe}.json`);
  }

  loadState(workspaceId: string): WorkspaceRequirementsState | null {
    const filePath = this.getReqPath(workspaceId);
    if (!fsSync.existsSync(filePath)) return null;
    try {
      return JSON.parse(fsSync.readFileSync(filePath, 'utf8')) as WorkspaceRequirementsState;
    } catch {
      return null;
    }
  }

  private async saveState(state: WorkspaceRequirementsState): Promise<void> {
    const filePath = this.getReqPath(state.workspaceId);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${crypto.randomBytes(5).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
    await fs.rename(tmp, filePath);
  }

  /**
   * Interprets a new request while preserving all previously accepted requirements
   * for the workspace so subsequent modifications cannot silently drop earlier capabilities.
   */
  async interpretAndPreserve(
    workspaceId: string,
    requestText: string,
    preservePrevious = true
  ): Promise<WorkspaceRequirementsState> {
    const safeWs = sanitizeWorkspaceId(workspaceId);
    const existing = preservePrevious ? this.loadState(safeWs) : null;
    const incoming = interpretRequestToRequirements(requestText);

    const merged: InterpretedRequirement[] = [];
    const seen = new Set<string>();

    // Preserve all previously accepted requirements first!
    if (existing) {
      for (const prev of existing.requirements) {
        if (prev.previouslyAccepted || prev.status === 'verified') {
          const key = `${prev.verb}:${prev.capability.toLowerCase()}`;
          seen.add(key);
          merged.push({
            ...prev,
            previouslyAccepted: true,
          });
        }
      }
    }

    for (const req of incoming) {
      const key = `${req.verb}:${req.capability.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(req);
    }

    const state: WorkspaceRequirementsState = {
      workspaceId: safeWs,
      version: (existing?.version || 0) + 1,
      requestSummary: requestText.trim() || existing?.requestSummary || '',
      updatedAt: new Date().toISOString(),
      allVerified: false,
      regressedCount: 0,
      verifiedCount: merged.filter((r) => r.status === 'verified').length,
      totalCount: merged.length,
      requirements: merged,
    };

    await this.saveState(state);
    return state;
  }

  /**
   * Independently verifies EACH requirement individually against actual workspace files
   * and isolated sandbox compilation + tests. Empty workspaces or UI-only shells without
   * corresponding executable functions/tests FAIL verification.
   */
  async verifyRequirementsAgainstWorkspace(
    workspaceId: string,
    files: SolverFile[],
    requestTextOverride?: string
  ): Promise<WorkspaceRequirementsState> {
    const safeWs = sanitizeWorkspaceId(workspaceId);
    let state = this.loadState(safeWs);

    if (requestTextOverride && requestTextOverride.trim()) {
      state = await this.interpretAndPreserve(safeWs, requestTextOverride.trim(), true);
    }
    if (!state || state.requirements.length === 0) {
      throw new Error('No requirements registered for this workspace yet. Interpret a request first.');
    }

    const now = new Date().toISOString();

    if (files.length === 0) {
      const failedReqs: InterpretedRequirement[] = state.requirements.map((r) => ({
        ...r,
        status: r.previouslyAccepted ? 'regressed' : 'failed',
        evidence: 'Workspace is empty (0 files); cannot verify any functional requirement.',
        matchedFiles: [],
        matchedSymbols: [],
        checkedAt: now,
      }));
      const next: WorkspaceRequirementsState = {
        ...state,
        updatedAt: now,
        allVerified: false,
        regressedCount: failedReqs.filter((r) => r.status === 'regressed').length,
        verifiedCount: 0,
        totalCount: failedReqs.length,
        requirements: failedReqs,
      };
      await this.saveState(next);
      return next;
    }

    // 1. Real isolated sandbox compile + test execution
    let sandboxOk = false;
    let sandboxLabel = 'Sandbox execution';
    let sandboxError = '';
    let sandboxTestsPassed = 0;

    let sandbox: Awaited<ReturnType<typeof createIsolatedSandbox>> | null = null;
    try {
      sandbox = await createIsolatedSandbox(files);
      const execRes = await verifySandboxWorkspace(sandbox.sandboxDir, files, 'auto');
      sandboxOk = execRes.ok;
      sandboxLabel = execRes.commandLabel;
      sandboxTestsPassed = execRes.testsPassed ?? 0;
      if (!execRes.ok) {
        sandboxError = (execRes.stderr || execRes.stdout || 'Sandbox failed').trim().slice(0, 220);
      }
    } finally {
      if (sandbox) await sandbox.cleanup().catch(() => {});
    }

    // 2. Inspect actual exports, code modules, and test coverage per requirement
    const inspected = inspectWorkspaceFiles(files);
    const codeFiles = files.filter((f) => /\.(ts|tsx|js|mjs|cjs|py)$/i.test(f.path));
    const testFiles = files.filter((f) => inspected.find((d) => d.path === f.path)?.isTest);

    const evaluated: InterpretedRequirement[] = state.requirements.map((req) => {
      const matchedFiles = new Set<string>();
      const matchedSymbols = new Set<string>();
      let testMentioned = false;

      for (const info of inspected) {
        if (!/\.(ts|tsx|js|mjs|cjs|py)$/i.test(info.path)) continue;
        const fileObj = files.find((f) => f.path === info.path);
        const contentLower = (fileObj?.content || '').toLowerCase();
        const pathLower = info.path.toLowerCase();

        // Check real exported symbols matching requirement keywords
        for (const sym of info.exports) {
          const symLower = sym.toLowerCase();
          if (req.keywords.some((kw) => symLower.includes(kw))) {
            matchedSymbols.add(sym);
            matchedFiles.add(info.path);
          }
        }

        // Check function/method definitions inside executable modules
        const fnMatches = [
          ...(fileObj?.content || '').matchAll(
            /(?:function|def|async\s+function)\s+([A-Za-z0-9_$]+)|(?:const|let)\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?\(/g
          ),
        ];
        for (const m of fnMatches) {
          const fnName = (m[1] || m[2] || '').toLowerCase();
          if (fnName && req.keywords.some((kw) => fnName.includes(kw))) {
            matchedSymbols.add(m[1] || m[2]);
            matchedFiles.add(info.path);
          }
        }

        if (info.isTest && req.keywords.some((kw) => contentLower.includes(kw) || pathLower.includes(kw))) {
          testMentioned = true;
        }
      }

      const hasExecutableImplementation = matchedSymbols.size > 0;
      const verifiedNow = sandboxOk && hasExecutableImplementation && (testFiles.length === 0 || testMentioned || sandboxTestsPassed > 0);

      let status: InterpretedRequirement['status'];
      let evidence: string;

      if (verifiedNow) {
        status = 'verified';
        evidence = `Verified individually: implemented by [${Array.from(matchedSymbols).slice(0, 4).join(', ')}] in ${Array.from(matchedFiles).slice(0, 3).join(', ')}; ${sandboxLabel} PASSED${testMentioned ? ' with direct test coverage' : ''}.`;
      } else {
        status = req.previouslyAccepted ? 'regressed' : 'failed';
        if (!sandboxOk) {
          evidence = `Executable verification failed (${sandboxLabel}): ${sandboxError}`;
        } else if (codeFiles.length === 0) {
          evidence = `No executable modules found (only UI/static assets); "${req.capability}" is not functionally implemented.`;
        } else if (!hasExecutableImplementation) {
          evidence = `No exported function or implementation found for "${req.verb}" (${req.capability}). Opening a UI shell is not proof of completion.`;
        } else {
          evidence = `Missing passing test evidence for "${req.capability}".`;
        }
      }

      return {
        ...req,
        status,
        previouslyAccepted: req.previouslyAccepted || status === 'verified',
        evidence,
        matchedFiles: Array.from(matchedFiles),
        matchedSymbols: Array.from(matchedSymbols),
        checkedAt: now,
      };
    });

    const verifiedCount = evaluated.filter((r) => r.status === 'verified').length;
    const regressedCount = evaluated.filter((r) => r.status === 'regressed').length;
    const nextState: WorkspaceRequirementsState = {
      ...state,
      updatedAt: now,
      allVerified: evaluated.length > 0 && verifiedCount === evaluated.length && regressedCount === 0,
      regressedCount,
      verifiedCount,
      totalCount: evaluated.length,
      requirements: evaluated,
    };

    await this.saveState(nextState);
    return nextState;
  }
}

export const requirementsInterpreter = new RequirementsInterpreterStore();
