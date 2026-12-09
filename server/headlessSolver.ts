import type {
  LearnedSolution,
  SolverExecutionReceipt,
  SolverExecutionResult,
  SolverFile,
  SolverFileDiff,
  SolverRunSummary,
  SolverRunnerKind,
  SolverStepEvent,
} from '../src/types/automind.ts';
import {
  computeFileDiff,
  createIsolatedSandbox,
  inspectWorkspaceFiles,
  isTestFile,
  sanitizeRelativePath,
  verifySandboxWorkspace,
} from './assignmentSandbox.ts';
import {
  applyDeclarativeRule,
  primitiveComposer,
  type ExecutablePrimitive,
} from './primitiveComposer.ts';

export interface HeadlessRunInput {
  assignment: string;
  files: SolverFile[];
  verifyMode?: SolverRunnerKind;
  targetFile?: string;
  maxIterations?: number;
  learnedSolutions?: LearnedSolution[];
}

export type HeadlessEventEmitter = (event: SolverStepEvent) => void;

interface RepairPrimitive {
  id: string;
  name: string;
  level: 1 | 2 | 3 | 4 | 5;
  tags: string[];
  description: string;
  matches: (errorText: string, files: SolverFile[]) => boolean;
  apply: (
    files: SolverFile[],
    errorText: string
  ) => Array<{ path: string; content: string; rationale: string }>;
}

/**
 * Composable, zero-LLM deterministic repair primitives.
 * Each primitive inspects actual error evidence + source structure rather than relying on hardcoded filenames.
 */
const REPAIR_PRIMITIVES: RepairPrimitive[] = [
  {
    id: 'prim-json-trailing-comma',
    name: 'JSON Syntax & Trailing Comma Repair',
    level: 2,
    tags: ['json', 'syntax', 'parser'],
    description: 'Removes trailing commas and stray comments from malformed JSON files.',
    matches: (err, files) =>
      files.some((f) => f.path.endsWith('.json')) && /json|unexpected token|trailing/i.test(err),
    apply: (files) => {
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (!f.path.endsWith('.json')) continue;
        try {
          JSON.parse(f.content);
        } catch {
          const repaired = f.content
            .replace(/^\s*\/\/.*$/gm, '')
            .replace(/,\s*([}\]])/g, '$1');
          try {
            JSON.parse(repaired);
            updates.push({
              path: f.path,
              content: repaired,
              rationale: 'Removed invalid JSON trailing commas/comments.',
            });
          } catch {
            // Could not repair deterministically
          }
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-esm-relative-extension',
    name: 'ESM Relative Import Extension Repair',
    level: 3,
    tags: ['esm', 'imports', 'typescript', 'node'],
    description: 'Appends explicit .ts/.mjs extensions to extensionless relative imports when Node ESM fails to resolve them.',
    matches: (err) => /ERR_MODULE_NOT_FOUND|Cannot find module|resolve/i.test(err),
    apply: (files) => {
      const pathSet = new Set(files.map((f) => f.path));
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (!/\.(ts|tsx|js|mjs)$/i.test(f.path)) continue;
        let changed = false;
        const next = f.content.replace(
          /(from\s+['"])(\.\.?\/[^'"]+)(['"])/g,
          (full, pre, rel, post) => {
            if (/\.(ts|tsx|js|mjs|cjs|json)$/i.test(rel)) return full;
            const clean = rel.replace(/^\.\//, '');
            if (pathSet.has(`${clean}.ts`)) {
              changed = true;
              return `${pre}${rel}.ts${post}`;
            }
            if (pathSet.has(`${clean}.mjs`)) {
              changed = true;
              return `${pre}${rel}.mjs${post}`;
            }
            if (pathSet.has(`${clean}.js`)) {
              changed = true;
              return `${pre}${rel}.js${post}`;
            }
            return full;
          }
        );
        if (changed) {
          updates.push({
            path: f.path,
            content: next,
            rationale: 'Added explicit ESM file extensions to relative imports.',
          });
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-missing-export',
    name: 'Missing Module Export Repair',
    level: 3,
    tags: ['exports', 'typescript', 'module'],
    description: 'Exports internal function/const/class declarations when tests or callers report missing named exports.',
    matches: (err) =>
      /has no exported member|declares\s+['"][A-Za-z0-9_$]+['"]\s+locally,\s+but it is not exported|does not provide an export named/i.test(
        err
      ),
    apply: (files, err) => {
      const missingSymbols = new Set<string>();
      const m1 = err.matchAll(/has no exported member ['"]([A-Za-z0-9_$]+)['"]/g);
      for (const m of m1) if (m[1]) missingSymbols.add(m[1]);
      const m2 = err.matchAll(/does not provide an export named ['"]([A-Za-z0-9_$]+)['"]/g);
      for (const m of m2) if (m[1]) missingSymbols.add(m[1]);
      const m3 = err.matchAll(
        /declares\s+['"]([A-Za-z0-9_$]+)['"]\s+locally,\s+but it is not exported/g
      );
      for (const m of m3) if (m[1]) missingSymbols.add(m[1]);

      if (missingSymbols.size === 0) return [];
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (isTestFile(f.path, f.content)) continue;
        let next = f.content;
        let changed = false;
        for (const sym of missingSymbols) {
          const declRegex = new RegExp(
            `^(\\s*)(?!export\\s+)((?:async\\s+)?(?:function|const|let|class|interface|type)\\s+${sym}\\b)`,
            'm'
          );
          if (declRegex.test(next)) {
            next = next.replace(declRegex, '$1export $2');
            changed = true;
          }
        }
        if (changed) {
          updates.push({
            path: f.path,
            content: next,
            rationale: `Exported missing symbol(s): ${Array.from(missingSymbols).join(', ')}.`,
          });
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-priority-sort-desc',
    name: 'Descending Priority Sort + Tie-Break Generalizer',
    level: 3,
    tags: ['sorting', 'priority', 'scheduler'],
    description: 'Corrects ascending numeric priority sort comparators into descending priority with deterministic ID tie-breaking.',
    matches: (err, files) =>
      files.some(
        (f) =>
          !isTestFile(f.path, f.content) &&
          /\.sort\s*\(\s*\(\s*([a-zA-Z0-9_]+)\s*,\s*([a-zA-Z0-9_]+)\s*\)\s*=>\s*\1\.priority\s*-\s*\2\.priority\s*\)/.test(
            f.content
          )
      ) && /priority|order|deepEqual|AssertionError/i.test(err),
    apply: (files) => {
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (isTestFile(f.path, f.content)) continue;
        const regex =
          /\.sort\s*\(\s*\(\s*([a-zA-Z0-9_]+)\s*,\s*([a-zA-Z0-9_]+)\s*\)\s*=>\s*\1\.priority\s*-\s*\2\.priority\s*\)/g;
        if (regex.test(f.content)) {
          const next = f.content.replace(
            regex,
            '.sort(($1, $2) => ($2.priority - $1.priority) || String($1.id).localeCompare(String($2.id)))'
          );
          updates.push({
            path: f.path,
            content: next,
            rationale: 'Flipped priority comparator to descending with deterministic id tie-break.',
          });
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-cycle-guard-dfs',
    name: 'Recursive Graph Cycle Detection Guard',
    level: 3,
    tags: ['graph', 'cycle', 'dfs', 'dependency'],
    description: 'Injects an active visiting-set guard into recursive dependency traversal to prevent stack overflow and throw Circular dependency detected.',
    matches: (err, files) =>
      (/Maximum call stack|Circular dependency/i.test(err) ||
        files.some((f) => isTestFile(f.path, f.content) && /Circular dependency/i.test(f.content))) &&
      files.some(
        (f) =>
          !isTestFile(f.path, f.content) &&
          /const visited = new Set/.test(f.content) &&
          !/const visiting = new Set/.test(f.content) &&
          /function visit\s*\(/.test(f.content)
      ),
    apply: (files) => {
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (isTestFile(f.path, f.content)) continue;
        if (
          /const visited = new Set/.test(f.content) &&
          !/const visiting = new Set/.test(f.content) &&
          /function visit\s*\(\s*([a-zA-Z0-9_]+)/.test(f.content)
        ) {
          const paramMatch = f.content.match(/function visit\s*\(\s*([a-zA-Z0-9_]+)/);
          const p = paramMatch?.[1] || 'task';
          let next = f.content.replace(
            /(const visited = new Set[^;]*;)/,
            '$1\n  const visiting = new Set<string>();'
          );
          next = next.replace(
            new RegExp(`(if\\s*\\(\\s*visited\\.has\\(${p}\\.id\\)\\s*\\)\\s*return;)`),
            `if (visiting.has(${p}.id)) throw new Error('Circular dependency detected');\n    $1\n    visiting.add(${p}.id);`
          );
          next = next.replace(
            new RegExp(`(visited\\.add\\(${p}\\.id\\);)`),
            `visiting.delete(${p}.id);\n    $1`
          );
          if (next !== f.content) {
            updates.push({
              path: f.path,
              content: next,
              rationale: 'Added visiting-set cycle detection throwing Error("Circular dependency detected").',
            });
          }
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-retry-bounds',
    name: 'Retry Loop Off-By-One & Error Narrowing Repair',
    level: 3,
    tags: ['retry', 'async', 'off-by-one'],
    description: 'Fixes while (attempts < maxRetries) to <= so initial attempt + maxRetries run, and rethrows Error cleanly.',
    matches: (err, files) =>
      files.some(
        (f) =>
          !isTestFile(f.path, f.content) &&
          /while\s*\(\s*([a-zA-Z0-9_]+)\s*<\s*maxRetries\s*\)/.test(f.content)
      ) && /retry|attempts|undefined|calls|permanent|AssertionError/i.test(err),
    apply: (files) => {
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (isTestFile(f.path, f.content)) continue;
        let next = f.content.replace(
          /while\s*\(\s*([a-zA-Z0-9_]+)\s*<\s*maxRetries\s*\)/g,
          'while ($1 <= maxRetries)'
        );
        next = next.replace(
          /throw\s+lastError\s+as\s+string\s*;/g,
          'throw lastError instanceof Error ? lastError : new Error(String(lastError));'
        );
        if (next !== f.content) {
          updates.push({
            path: f.path,
            content: next,
            rationale: 'Fixed retry loop bound (<= maxRetries) and Error rethrow narrowing.',
          });
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-bfs-shortest-path',
    name: 'DFS-to-BFS Queue & Unreachable Null Repair',
    level: 3,
    tags: ['graph', 'bfs', 'shortest-path', 'routing'],
    description: 'Converts stack-based frontier.pop() traversal into FIFO queue frontier.shift() and returns null when destination is unreachable.',
    matches: (err, files) =>
      files.some(
        (f) =>
          !isTestFile(f.path, f.content) &&
          /frontier\.pop\s*\(\s*\)/.test(f.content)
      ) && /route|path|null|shortest|AssertionError/i.test(err),
    apply: (files) => {
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (isTestFile(f.path, f.content)) continue;
        let next = f.content.replace(/frontier\.pop\s*\(\s*\)/g, 'frontier.shift()');
        next = next.replace(/return\s+\[\s*\]\s*;\s*\n\}/g, 'return null;\n}');
        if (next !== f.content) {
          updates.push({
            path: f.path,
            content: next,
            rationale: 'Replaced DFS frontier.pop() with BFS frontier.shift() and returned null on unreachable goal.',
          });
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-int8-quantization-math',
    name: 'Symmetric Int8 Zero-Guard & Range Clamp Repair',
    level: 3,
    tags: ['quantization', 'int8', 'math', 'zero-division'],
    description: 'Fixes symmetric int8 divisor (127), prevents division-by-zero on all-zero tensors, and clamps values to [-127, 127].',
    matches: (err, files) =>
      files.some(
        (f) =>
          !isTestFile(f.path, f.content) &&
          /maxAbs\s*\/\s*255|quantizeSymmetricInt8/i.test(f.content)
      ) && /quantize|NaN|Infinity|127|scale|AssertionError/i.test(err),
    apply: (files) => {
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (isTestFile(f.path, f.content)) continue;
        const blockRegex =
          /const\s+maxAbs\s*=\s*Math\.max\(\.\.\.values\.map\(\(v\)\s*=>\s*Math\.abs\(v\)\)\);\s*\n\s*const\s+scale\s*=\s*maxAbs\s*\/\s*255;\s*\n\s*const\s+quantized\s*=\s*values\.map\(\(v\)\s*=>\s*Math\.round\(v\s*\/\s*scale\)\);/;
        if (blockRegex.test(f.content)) {
          const next = f.content.replace(
            blockRegex,
            `const maxAbs = values.length > 0 ? Math.max(...values.map((v) => Math.abs(v))) : 0;\n  if (maxAbs === 0) return { scale: 1, quantized: values.map(() => 0) };\n  const scale = maxAbs / 127;\n  const quantized = values.map((v) => Math.max(-127, Math.min(127, Math.round(v / scale))));`
          );
          updates.push({
            path: f.path,
            content: next,
            rationale: 'Repaired symmetric int8 scale (maxAbs / 127), zero-tensor guard, and [-127, 127] clamping.',
          });
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-lru-cache-recency',
    name: 'LRU Cache Recency Refresh & Eviction Guard',
    level: 3,
    tags: ['cache', 'lru', 'map', 'data-structures'],
    description: 'Refreshes Map insertion order on get() and avoids premature eviction when updating an existing key in set().',
    matches: (err, files) =>
      files.some(
        (f) =>
          !isTestFile(f.path, f.content) &&
          /class\s+LRUCache/.test(f.content)
      ) && /LRU|evict|recency|undefined|AssertionError/i.test(err),
    apply: (files) => {
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (isTestFile(f.path, f.content)) continue;
        let next = f.content;
        next = next.replace(
          /get\s*\(\s*key\s*\)\s*\{\s*\n\s*if\s*\(!this\.map\.has\(key\)\)\s*return\s+undefined;[\s\S]*?return\s+this\.map\.get\(key\);\s*\n\s*\}/,
          `get(key) {\n    if (!this.map.has(key)) return undefined;\n    const val = this.map.get(key);\n    this.map.delete(key);\n    this.map.set(key, val);\n    return val;\n  }`
        );
        next = next.replace(
          /set\s*\(\s*key\s*,\s*value\s*\)\s*\{\s*\n\s*if\s*\(this\.map\.size\s*>=\s*this\.capacity\)\s*\{[\s\S]*?this\.map\.set\(key,\s*value\);\s*\n\s*\}/,
          `set(key, value) {\n    if (this.map.has(key)) {\n      this.map.delete(key);\n    } else if (this.map.size >= this.capacity) {\n      const oldestKey = this.map.keys().next().value;\n      this.map.delete(oldestKey);\n    }\n    this.map.set(key, value);\n  }`
        );
        if (next !== f.content) {
          updates.push({
            path: f.path,
            content: next,
            rationale: 'Updated LRUCache.get to refresh Map recency and guarded LRUCache.set against evicting on key updates.',
          });
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-expression-precedence',
    name: 'Arithmetic Operator Precedence & Zero-Division Guard',
    level: 3,
    tags: ['parser', 'math', 'precedence', 'division-by-zero'],
    description: 'Upgrades flat left-to-right arithmetic evaluation to evaluate * and / before + and - while throwing Error("Division by zero").',
    matches: (err, files) =>
      files.some(
        (f) =>
          !isTestFile(f.path, f.content) &&
          /function\s+evaluateExpression/.test(f.content)
      ) && /precedence|Division by zero|evaluateExpression|AssertionError/i.test(err),
    apply: (files) => {
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (isTestFile(f.path, f.content)) continue;
        const fnRegex = /export\s+function\s+evaluateExpression\s*\(\s*expr\s*\)\s*\{[\s\S]*?\n\}/;
        if (fnRegex.test(f.content)) {
          const replacement = `export function evaluateExpression(expr) {
  const tokens = expr.trim().split(/\\s+/);
  const values = [Number(tokens[0])];
  const ops = [];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i];
    const rhs = Number(tokens[i + 1]);
    if (op === '*' || op === '/') {
      const lhs = values.pop();
      if (op === '/') {
        if (rhs === 0) throw new Error('Division by zero');
        values.push(lhs / rhs);
      } else {
        values.push(lhs * rhs);
      }
    } else {
      ops.push(op);
      values.push(rhs);
    }
  }
  let acc = values[0];
  for (let i = 0; i < ops.length; i++) {
    acc = ops[i] === '+' ? acc + values[i + 1] : acc - values[i + 1];
  }
  return acc;
}`;
          const next = f.content.replace(fnRegex, replacement);
          updates.push({
            path: f.path,
            content: next,
            rationale: 'Replaced left-to-right evaluator with two-pass * / precedence and Division by zero guard.',
          });
        }
      }
      return updates;
    },
  },
  {
    id: 'prim-const-reassignment',
    name: 'Const Reassignment to Let Repair',
    level: 2,
    tags: ['typescript', 'javascript', 'syntax'],
    description: 'Converts const declarations to let when compiler or runtime reports assignment to a constant variable.',
    matches: (err) => /Cannot assign to ['"]([A-Za-z0-9_$]+)['"] because it is a constant|Assignment to constant variable/i.test(err),
    apply: (files, err) => {
      const match = err.match(/Cannot assign to ['"]([A-Za-z0-9_$]+)['"]/);
      const varName = match?.[1];
      if (!varName) return [];
      const updates: Array<{ path: string; content: string; rationale: string }> = [];
      for (const f of files) {
        if (isTestFile(f.path, f.content)) continue;
        const re = new RegExp(`\\bconst\\s+(${varName}\\b)`, 'g');
        if (re.test(f.content)) {
          updates.push({
            path: f.path,
            content: f.content.replace(re, 'let $1'),
            rationale: `Changed const ${varName} to let ${varName}.`,
          });
        }
      }
      return updates;
    },
  },
];

function matchLearnedMemoryForHeadless(
  assignment: string,
  errorText: string,
  solutions: LearnedSolution[]
): LearnedSolution[] {
  if (!Array.isArray(solutions) || solutions.length === 0) return [];
  const haystack = `${assignment} ${errorText}`.toLowerCase();
  return solutions
    .filter((sol) => {
      const tokens = [sol.title, sol.errorSignature, sol.problemPattern, ...(sol.tags || [])]
        .join(' ')
        .toLowerCase()
        .split(/[^a-z0-9_-]+/)
        .filter((w) => w.length >= 3);
      let hits = 0;
      for (const t of new Set(tokens)) {
        if (haystack.includes(t)) hits++;
      }
      return hits >= 2;
    })
    .slice(0, 4);
}

/**
 * Runs the full Read -> Understand -> Diagnose -> Compose -> Execute -> Verify -> Correct -> Learn -> Deliver
 * loop completely WITHOUT any LLM using composable deterministic engineering primitives.
 */
export async function runHeadlessAssignment(
  input: HeadlessRunInput,
  emit: HeadlessEventEmitter,
  signal?: AbortSignal
): Promise<SolverRunSummary> {
  const startedAt = new Date().toISOString();
  const startWall = Date.now();
  const startCpu = process.cpuUsage();
  const runId = `headless_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const maxIterations = Math.min(Math.max(Number(input.maxIterations) || 5, 1), 6);
  const verifyMode: SolverRunnerKind = input.verifyMode || 'auto';
  const assignment = (input.assignment || 'Diagnose and repair project headlessly').trim();

  const initialFiles: SolverFile[] = input.files.map((f) => ({
    path: sanitizeRelativePath(f.path),
    content: typeof f.content === 'string' ? f.content : '',
    pieceId: f.pieceId,
  }));

  const currentFileMap = new Map<string, SolverFile>();
  const initialFileMap = new Map<string, string>();
  for (const f of initialFiles) {
    currentFileMap.set(f.path, { ...f });
    initialFileMap.set(f.path, f.content);
  }

  let stepSeq = 0;
  let operationsCount = 0;
  const primitivesAttempted: string[] = [];
  const primitivesSucceeded: string[] = [];
  const failedApproaches: string[] = [];

  const makeEvent = (
    capability: SolverStepEvent['capability'],
    status: SolverStepEvent['status'],
    iteration: number,
    title: string,
    detail: string,
    extra?: Partial<SolverStepEvent>
  ): SolverStepEvent => ({
    id: `hstep_${Date.now()}_${++stepSeq}`,
    capability,
    status,
    iteration,
    title,
    detail,
    timestamp: new Date().toISOString(),
    ...extra,
  });

  const getCurrentFiles = (): SolverFile[] => Array.from(currentFileMap.values());
  const sandbox = await createIsolatedSandbox(initialFiles);

  try {
    const checkAborted = () => {
      if (signal?.aborted) throw new Error('Headless run stopped by user.');
    };

    // 1. READ
    checkAborted();
    const deps = inspectWorkspaceFiles(getCurrentFiles());
    const testCount = deps.filter((d) => d.isTest).length;
    operationsCount++;
    emit(
      makeEvent(
        'read',
        'passed',
        0,
        `Headless Read: ${deps.length} ${deps.length === 1 ? 'file' : 'files'} inspected (No LLM)`,
        `Parsed imports, exports, and ${testCount} test ${testCount === 1 ? 'target' : 'targets'} inside an isolated workspace.`,
        { dependencies: deps }
      )
    );

    // 2. BASELINE EXECUTE & VERIFY
    checkAborted();
    operationsCount++;
    emit(
      makeEvent(
        'execute',
        'running',
        0,
        'Running baseline compile & tests (Headless)',
        'Executing local compiler and test runner before composing repairs.'
      )
    );
    let lastExec: SolverExecutionResult = await verifySandboxWorkspace(
      sandbox.sandboxDir,
      getCurrentFiles(),
      verifyMode,
      input.targetFile
    );
    emit(
      makeEvent(
        'verify',
        lastExec.ok ? 'passed' : 'failed',
        0,
        lastExec.ok
          ? `Baseline passed (${lastExec.durationMs}ms)`
          : `Baseline failed (exit ${lastExec.exitCode})`,
        lastExec.commandLabel,
        { execution: lastExec }
      )
    );

    // 3. UNDERSTAND + LEARNED MEMORY MATCH
    checkAborted();
    const baselineError = `${lastExec.stderr}\n${lastExec.stdout}`;
    const matchedMemory = matchLearnedMemoryForHeadless(
      assignment,
      baselineError,
      input.learnedSolutions || []
    );
    const reusedSolutionIds = matchedMemory.map((m) => m.id);
    const prioritizedPrimitiveIds = new Set<string>(
      matchedMemory.flatMap((m) => m.primitiveIds || [])
    );

    operationsCount++;
    emit(
      makeEvent(
        'understand',
        'passed',
        0,
        reusedSolutionIds.length > 0
          ? `Mapped graph & matched ${reusedSolutionIds.length} learned ${reusedSolutionIds.length === 1 ? 'primitive' : 'primitives'}`
          : 'Mapped dependency graph & candidate primitives (No LLM)',
        `Identified ${deps.length} modules, ${REPAIR_PRIMITIVES.length} native primitives available${
          reusedSolutionIds.length > 0
            ? `, prioritizing learned patterns: ${matchedMemory.map((m) => m.title).join(', ')}`
            : ''
        }.`,
        { dependencies: deps, reusedSolutionIds }
      )
    );

    // Build unified primitive pool: 11 built-ins + retained discovered primitives + distinct composed capabilities
    const builtinExecs: ExecutablePrimitive[] = REPAIR_PRIMITIVES.map((p) => ({
      ...p,
      kind: 'builtin' as const,
      constituentIds: [],
    }));
    const dynamicExecs = primitiveComposer.getExecutablePrimitives(builtinExecs);
    const allPrimitives: ExecutablePrimitive[] = [...builtinExecs, ...dynamicExecs];

    // 4. ITERATIVE CLOSED LOOP (Diagnose -> Compose -> Execute -> Verify -> Discover -> Retain)
    let verified = lastExec.ok;
    let iterationsUsed = 0;
    const triedPrimitiveIds = new Set<string>();
    const succeededPrimitivesMeta: Array<{ id: string; name: string; kind: string; tags: string[] }> = [];
    let highestLevel: 1 | 2 | 3 | 4 | 5 = 1;

    for (let iter = 1; !verified && iter <= maxIterations; iter++) {
      checkAborted();
      iterationsUsed = iter;
      const errText = `${lastExec.stderr}\n${lastExec.stdout}\n${assignment}`;

      // Rank candidate primitives: prioritized learned + retained composed/discovered + built-ins
      const candidates = allPrimitives
        .filter((prim) => !triedPrimitiveIds.has(prim.id) && prim.matches(errText, getCurrentFiles()))
        .sort((a, b) => {
          const aScore =
            (prioritizedPrimitiveIds.has(a.id) ? 4 : 0) +
            (a.kind === 'composed' ? 2 : a.kind === 'discovered' ? 1 : 0);
          const bScore =
            (prioritizedPrimitiveIds.has(b.id) ? 4 : 0) +
            (b.kind === 'composed' ? 2 : b.kind === 'discovered' ? 1 : 0);
          return bScore - aScore;
        });

      const phaseCap = iter === 1 ? 'diagnose' : 'correct';
      if (candidates.length === 0) {
        // NATIVE PRIMITIVE DISCOVERY: synthesize, sandbox-test, and retain brand-new executable primitives!
        const discoveredProposals = primitiveComposer.proposeCandidatePrimitives(
          errText,
          getCurrentFiles()
        );
        let discoveredSuccess = false;

        for (const proposal of discoveredProposals) {
          checkAborted();
          const updates = applyDeclarativeRule(proposal.rule, getCurrentFiles());
          if (updates.length === 0) continue;

          const preDiscoverySnapshot = new Map<string, string>(
            getCurrentFiles().map((f) => [f.path, f.content])
          );
          const proposalDiffs: SolverFileDiff[] = [];

          for (const u of updates) {
            const safePath = sanitizeRelativePath(u.path);
            const existing = currentFileMap.get(safePath);
            await sandbox.writeFile(safePath, u.content);
            proposalDiffs.push(computeFileDiff(safePath, existing?.content, u.content));
            currentFileMap.set(safePath, {
              path: safePath,
              content: u.content,
              pieceId: existing?.pieceId,
            });
          }

          operationsCount++;
          const testExec = await verifySandboxWorkspace(
            sandbox.sandboxDir,
            getCurrentFiles(),
            verifyMode,
            input.targetFile
          );
          const prevFails = lastExec.testsFailed ?? (lastExec.ok ? 0 : 999);
          const nextFails = testExec.testsFailed ?? (testExec.ok ? 0 : 999);

          if (testExec.ok || nextFails < prevFails) {
            const retained = await primitiveComposer.retainDiscoveredPrimitive({
              name: proposal.name,
              tags: proposal.tags,
              description: proposal.description,
              rule: proposal.rule,
              failureSignature: errText.slice(0, 220),
              verificationCommand: testExec.commandLabel,
            });
            triedPrimitiveIds.add(retained.id);
            primitivesAttempted.push(retained.id);
            primitivesSucceeded.push(retained.id);
            succeededPrimitivesMeta.push({
              id: retained.id,
              name: retained.name,
              kind: 'discovered',
              tags: retained.tags,
            });
            highestLevel = 5;
            lastExec = testExec;
            discoveredSuccess = true;

            emit(
              makeEvent(
                'compose',
                'passed',
                iter,
                `Discovered & verified new native primitive: "${retained.name}"`,
                `${retained.description} (Retained as ${retained.id} for reuse without LLM).`,
                { diffs: proposalDiffs, execution: testExec }
              )
            );

            if (testExec.ok) {
              verified = true;
            }
            break;
          } else {
            // Rollback failed discovery candidate cleanly
            for (const [p, content] of preDiscoverySnapshot.entries()) {
              await sandbox.writeFile(p, content);
              const cur = currentFileMap.get(p);
              if (cur) currentFileMap.set(p, { ...cur, content });
            }
            failedApproaches.push(`discovery(${proposal.name}): did not reduce failures`);
          }
        }

        if (discoveredSuccess) {
          continue;
        }

        emit(
          makeEvent(
            phaseCap,
            'failed',
            iter,
            'No additional built-in, retained, or discovered primitives resolved this failure',
            `Tried ${primitivesAttempted.length} primitives and ${discoveredProposals.length} synthesized discovery candidate(s). Inspect diagnostics or run With LLM mode for open-ended synthesis.`
          )
        );
        break;
      }

      emit(
        makeEvent(
          phaseCap,
          'passed',
          iter,
          `Matched ${candidates.length} native ${candidates.length === 1 ? 'primitive' : 'primitives'} (cycle ${iter})`,
          candidates.map((c) => `[${c.kind}] ${c.name}: ${c.description}`).join('\n')
        )
      );

      // Apply matched primitives and track before/after diffs
      const iterDiffs: SolverFileDiff[] = [];
      const appliedThisCycle: ExecutablePrimitive[] = [];
      const preCycleSnapshot = new Map<string, string>(
        getCurrentFiles().map((f) => [f.path, f.content])
      );

      for (const prim of candidates) {
        triedPrimitiveIds.add(prim.id);
        primitivesAttempted.push(prim.id);
        operationsCount++;

        const updates = prim.apply(getCurrentFiles(), errText);
        if (updates.length === 0) {
          failedApproaches.push(`${prim.id}: no matching AST/code pattern modified`);
          continue;
        }

        for (const u of updates) {
          const safePath = sanitizeRelativePath(u.path);
          const existing = currentFileMap.get(safePath);
          await sandbox.writeFile(safePath, u.content);
          iterDiffs.push(computeFileDiff(safePath, existing?.content, u.content));
          currentFileMap.set(safePath, {
            path: safePath,
            content: u.content,
            pieceId: existing?.pieceId,
          });
        }
        appliedThisCycle.push(prim);
        if (prim.level > highestLevel) highestLevel = prim.level;
      }

      if (iterDiffs.length === 0) {
        continue;
      }

      if (appliedThisCycle.length >= 2 && highestLevel < 4) {
        highestLevel = 4; // Composed multiple primitives together
      }

      emit(
        makeEvent(
          'compose',
          'passed',
          iter,
          `Composed ${appliedThisCycle.length} primitive${appliedThisCycle.length === 1 ? '' : 's'} across ${iterDiffs.length} file edit${iterDiffs.length === 1 ? '' : 's'}`,
          appliedThisCycle.map((p) => p.name).join(' + '),
          { diffs: iterDiffs }
        )
      );

      // EXECUTE & VERIFY
      checkAborted();
      operationsCount++;
      emit(
        makeEvent(
          'execute',
          'running',
          iter,
          `Verifying headless composition (cycle ${iter})`,
          'Running isolated compiler and unit tests.'
        )
      );

      const nextExec = await verifySandboxWorkspace(
        sandbox.sandboxDir,
        getCurrentFiles(),
        verifyMode,
        input.targetFile
      );

      const prevFailCount = lastExec.testsFailed ?? (lastExec.ok ? 0 : 999);
      const nextFailCount = nextExec.testsFailed ?? (nextExec.ok ? 0 : 999);

      if (nextExec.ok || nextFailCount < prevFailCount) {
        for (const prim of appliedThisCycle) {
          primitivesSucceeded.push(prim.id);
          succeededPrimitivesMeta.push({
            id: prim.id,
            name: prim.name,
            kind: prim.kind,
            tags: prim.tags,
          });
        }
        lastExec = nextExec;
      } else {
        // Adaptation: rollback unproductive edits and record failed approach
        for (const [p, content] of preCycleSnapshot.entries()) {
          await sandbox.writeFile(p, content);
          const cur = currentFileMap.get(p);
          if (cur) currentFileMap.set(p, { ...cur, content });
        }
        for (const prim of appliedThisCycle) {
          failedApproaches.push(`${prim.id}: did not reduce failures (exit ${nextExec.exitCode})`);
        }
        lastExec = nextExec;
      }

      const testSummary =
        typeof lastExec.testsTotal === 'number'
          ? `${lastExec.testsPassed ?? 0}/${lastExec.testsTotal} tests passed`
          : lastExec.ok
          ? 'Build & execution succeeded'
          : `Exited with code ${lastExec.exitCode}`;

      emit(
        makeEvent(
          'verify',
          lastExec.ok ? 'passed' : 'failed',
          iter,
          lastExec.ok
            ? `Verified headlessly on cycle ${iter} (${testSummary})`
            : `Cycle ${iter} still failing (${testSummary})`,
          `${lastExec.commandLabel} (${lastExec.durationMs}ms)`,
          { execution: lastExec }
        )
      );

      if (lastExec.ok) {
        verified = true;
        break;
      }
    }

    // Compute net diffs
    const allDiffs: SolverFileDiff[] = [];
    const allPaths = new Set<string>([...initialFileMap.keys(), ...currentFileMap.keys()]);
    for (const p of allPaths) {
      const before = initialFileMap.get(p);
      const after = currentFileMap.get(p)?.content;
      if (before !== after) {
        allDiffs.push(computeFileDiff(p, before, after));
      }
    }

    // 5. LEARN & COMPOSE (retain distinct composed capabilities + generalized lessons)
    let learnedSolution: LearnedSolution | undefined;
    if (verified && primitivesSucceeded.length > 0) {
      // Whenever >=2 atomic/discovered primitives succeed together, retain them as a distinct Composed Capability
      const atomicConstituents = succeededPrimitivesMeta.filter((m) => m.kind !== 'composed');
      const uniqueConstituentIds = Array.from(new Set(atomicConstituents.map((m) => m.id)));
      let composedRecordId: string | undefined;
      if (uniqueConstituentIds.length >= 2) {
        try {
          const composedRec = await primitiveComposer.retainComposedCapability({
            constituentIds: uniqueConstituentIds,
            constituentNames: uniqueConstituentIds.map(
              (id) => atomicConstituents.find((m) => m.id === id)?.name || id
            ),
            tags: atomicConstituents.flatMap((m) => m.tags),
            failureSignature: baselineError.trim().slice(0, 220) || 'Composed headless repair',
            verificationCommand: lastExec.commandLabel,
          });
          composedRecordId = composedRec.id;
        } catch {
          // Non-fatal registry write error
        }
      }

      const usedNames = Array.from(new Set(succeededPrimitivesMeta.map((m) => m.name)));
      const usedTags = Array.from(new Set(succeededPrimitivesMeta.flatMap((m) => m.tags)));
      learnedSolution = {
        id: `hmem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title:
          usedNames.length === 1
            ? usedNames[0]
            : `Composed Capability (${usedNames.length} Primitives${composedRecordId ? ` · ${composedRecordId}` : ''})`,
        problemPattern: assignment.slice(0, 160),
        errorSignature: baselineError.trim().slice(0, 220) || 'Headless verification repair',
        fixStrategy: usedNames.join(' + '),
        tags: Array.from(new Set(['headless', ...usedTags])).slice(0, 6),
        verificationSummary: `${lastExec.commandLabel} · exit 0 (${lastExec.durationMs}ms)`,
        createdAt: new Date().toISOString(),
        timesReused: 0,
        learningLevel: highestLevel,
        primitiveIds: Array.from(new Set([...primitivesSucceeded, ...(composedRecordId ? [composedRecordId] : [])])),
        failedApproaches: failedApproaches.length > 0 ? failedApproaches : undefined,
      };

      emit(
        makeEvent(
          'learn',
          'passed',
          iterationsUsed,
          `Retained Level ${highestLevel} lesson: "${learnedSolution.title}"`,
          learnedSolution.fixStrategy,
          { learnedSolution }
        )
      );
    }

    const completedAt = new Date().toISOString();
    const cpuDelta = process.cpuUsage(startCpu);
    const receipt: SolverExecutionReceipt = {
      runId,
      mode: 'headless',
      startedAt,
      completedAt,
      durationMs: Date.now() - startWall,
      operationsCount,
      memoryRssMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
      cpuMs: Number(((cpuDelta.user + cpuDelta.system) / 1000).toFixed(1)),
      primitivesAttempted,
      primitivesSucceeded,
      failedApproaches,
      learningLevelReached: highestLevel,
      sandboxIsolated: true,
      verified,
    };

    const summaryText = verified
      ? `Verified headlessly (Zero LLM) in ${iterationsUsed || 1} ${iterationsUsed === 1 ? 'cycle' : 'cycles'} using ${primitivesSucceeded.length} native ${primitivesSucceeded.length === 1 ? 'primitive' : 'primitives'} (${receipt.durationMs}ms).`
      : `Headless verification finished after ${iterationsUsed} ${iterationsUsed === 1 ? 'cycle' : 'cycles'} without full pass. Switch to "With LLM" for open-ended repairs.`;

    emit(
      makeEvent(
        'deliver',
        verified ? 'passed' : 'failed',
        iterationsUsed,
        verified ? 'Verified Headless Delivery Ready' : 'Headless Run Incomplete',
        summaryText,
        {
          diffs: allDiffs,
          execution: lastExec,
          learnedSolution,
          reusedSolutionIds,
        }
      )
    );

    return {
      verified,
      iterationsUsed,
      maxIterations,
      summary: summaryText,
      finalFiles: getCurrentFiles(),
      allDiffs,
      finalVerification: lastExec,
      learnedSolution,
      reusedSolutionIds,
      completedAt,
      receipt,
    };
  } finally {
    await sandbox.cleanup();
  }
}

export function getBuiltinPrimitivesSummary() {
  return REPAIR_PRIMITIVES.map((p) => ({
    id: p.id,
    name: p.name,
    kind: 'builtin' as const,
    level: p.level,
    tags: p.tags,
    description: p.description,
    constituentIds: [] as string[],
  }));
}

