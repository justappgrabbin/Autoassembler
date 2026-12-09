import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type {
  SolverDependencyInfo,
  SolverExecutionResult,
  SolverFile,
  SolverFileDiff,
  SolverRunnerKind,
} from '../src/types/automind.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const BIN_DIR = path.join(PROJECT_ROOT, 'node_modules', '.bin');
const TYPES_DIR = path.join(PROJECT_ROOT, 'node_modules', '@types');

// File count and total byte limits are disabled (0 = unlimited) by default for self-hosted/large repos.
// Operators on constrained hosts may optionally set AUTOMIND_MAX_SANDBOX_FILES or AUTOMIND_MAX_SANDBOX_BYTES.
const MAX_FILES = Number(process.env.AUTOMIND_MAX_SANDBOX_FILES || '0');
const MAX_TOTAL_BYTES = Number(process.env.AUTOMIND_MAX_SANDBOX_BYTES || '0');
const COMMAND_TIMEOUT_MS = Number(process.env.AUTOMIND_COMMAND_TIMEOUT_MS || '12000');
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;

export function sanitizeRelativePath(rawPath: string): string {
  const cleaned = String(rawPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();

  if (!cleaned || cleaned.includes('\0')) {
    throw new Error(`Invalid file path: "${rawPath}"`);
  }

  const parts = cleaned.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  if (parts.length === 0 || parts.some((seg) => seg === '..')) {
    throw new Error(`Path traversal is not permitted: "${rawPath}"`);
  }

  return parts.join('/');
}

export function resolveConfinedPath(sandboxDir: string, relPath: string): string {
  const safeRel = sanitizeRelativePath(relPath);
  const resolved = path.resolve(sandboxDir, safeRel);
  const boundary = sandboxDir.endsWith(path.sep) ? sandboxDir : sandboxDir + path.sep;
  if (!resolved.startsWith(boundary)) {
    throw new Error(`Resolved path escapes sandbox: "${relPath}"`);
  }
  return resolved;
}

export function detectLanguage(filePath: string): SolverDependencyInfo['language'] {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.mts')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return 'javascript';
  }
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  return 'other';
}

export function isTestFile(filePath: string, content: string): boolean {
  const lower = filePath.toLowerCase();
  if (/(^|\/)([^/]+\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs))$/.test(lower)) return true;
  if (/(^|\/)(test|tests|__tests__)\/.+\.(ts|tsx|js|jsx|mjs|cjs)$/.test(lower)) return true;
  if (content.includes("from 'node:test'") || content.includes('from "node:test"') || content.includes("require('node:test')")) {
    return true;
  }
  return false;
}

export function inspectWorkspaceFiles(files: SolverFile[]): SolverDependencyInfo[] {
  return files.map((file) => {
    const content = file.content || '';
    const imports = new Set<string>();
    const exports = new Set<string>();

    const importRegex = /(?:import\s+(?:[\s\S]*?\s+from\s+)?|require\s*\(\s*)['"]([^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = importRegex.exec(content)) !== null) {
      if (m[1]) imports.add(m[1]);
    }

    const exportRegex =
      /export\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z0-9_$]+)/g;
    while ((m = exportRegex.exec(content)) !== null) {
      if (m[1]) exports.add(m[1]);
    }

    if (/module\.exports\s*=/.test(content)) {
      exports.add('module.exports');
    }

    return {
      path: file.path,
      lines: content.length === 0 ? 0 : content.split('\n').length,
      bytes: Buffer.byteLength(content, 'utf8'),
      isTest: isTestFile(file.path, content),
      language: detectLanguage(file.path),
      imports: Array.from(imports),
      exports: Array.from(exports),
    };
  });
}

export function computeFileDiff(
  filePath: string,
  before: string | undefined,
  after: string | undefined
): SolverFileDiff {
  const oldText = before ?? '';
  const newText = after ?? '';
  const action: SolverFileDiff['action'] =
    before === undefined ? 'created' : after === undefined ? 'deleted' : 'modified';

  const oldLines = oldText ? oldText.split('\n') : [];
  const newLines = newText ? newText.split('\n') : [];

  const oldCounts = new Map<string, number>();
  for (const line of oldLines) {
    oldCounts.set(line, (oldCounts.get(line) || 0) + 1);
  }
  let shared = 0;
  for (const line of newLines) {
    const count = oldCounts.get(line) || 0;
    if (count > 0) {
      shared++;
      oldCounts.set(line, count - 1);
    }
  }

  return {
    path: filePath,
    action,
    before: oldText,
    after: newText,
    linesAdded: Math.max(0, newLines.length - shared),
    linesRemoved: Math.max(0, oldLines.length - shared),
  };
}

export interface IsolatedSandbox {
  sandboxDir: string;
  writeFile: (relPath: string, content: string) => Promise<void>;
  deleteFile: (relPath: string) => Promise<void>;
  cleanup: () => Promise<void>;
}

export async function createIsolatedSandbox(initialFiles: SolverFile[]): Promise<IsolatedSandbox> {
  if (!Array.isArray(initialFiles) || initialFiles.length === 0) {
    throw new Error('At least one file is required to create an execution workspace.');
  }
  if (MAX_FILES > 0 && initialFiles.length > MAX_FILES) {
    throw new Error(`Workspace exceeds configured file count limit (${MAX_FILES}).`);
  }

  if (MAX_TOTAL_BYTES > 0) {
    let totalBytes = 0;
    for (const f of initialFiles) {
      totalBytes += Buffer.byteLength(f.content || '', 'utf8');
    }
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error(`Workspace exceeds configured ${MAX_TOTAL_BYTES} byte sandbox limit.`);
    }
  }

  const sandboxDir = await fs.mkdtemp(path.join(os.tmpdir(), 'automind-solver-'));

  const writeFile = async (relPath: string, content: string) => {
    const target = resolveConfinedPath(sandboxDir, relPath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
  };

  const deleteFile = async (relPath: string) => {
    const target = resolveConfinedPath(sandboxDir, relPath);
    await fs.rm(target, { force: true });
  };

  try {
    for (const file of initialFiles) {
      await writeFile(file.path, file.content || '');
    }
  } catch (err) {
    await fs.rm(sandboxDir, { recursive: true, force: true });
    throw err;
  }

  return {
    sandboxDir,
    writeFile,
    deleteFile,
    cleanup: async () => {
      await fs.rm(sandboxDir, { recursive: true, force: true });
    },
  };
}

function buildSanitizedEnv(sandboxDir: string): NodeJS.ProcessEnv {
  // Explicitly strip all host secrets (including GEMINI_API_KEY) from child processes
  return {
    PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
    NODE_ENV: 'test',
    HOME: sandboxDir,
    TMPDIR: sandboxDir,
    NO_COLOR: '1',
    FORCE_COLOR: '0',
  };
}

function truncateOutput(text: string, maxChars = 16000): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n... [output truncated to ${maxChars} chars]`;
}

function execSafeBinary(
  binaryPath: string,
  args: string[],
  cwd: string,
  timeoutMs = COMMAND_TIMEOUT_MS
): Promise<{ ok: boolean; exitCode: number; durationMs: number; stdout: string; stderr: string }> {
  const started = Date.now();
  return new Promise((resolve) => {
    execFile(
      binaryPath,
      args,
      {
        cwd,
        env: buildSanitizedEnv(cwd),
        timeout: timeoutMs,
        maxBuffer: MAX_OUTPUT_BYTES,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const durationMs = Date.now() - started;
        if (!error) {
          resolve({
            ok: true,
            exitCode: 0,
            durationMs,
            stdout: truncateOutput(String(stdout || '')),
            stderr: truncateOutput(String(stderr || '')),
          });
          return;
        }
        const errObj = error as NodeJS.ErrnoException & { code?: number | string; killed?: boolean };
        const exitCode = typeof errObj.code === 'number' ? errObj.code : 1;
        const timeoutNote = errObj.killed
          ? `\nProcess terminated after exceeding ${timeoutMs / 1000}s execution timeout.`
          : '';
        resolve({
          ok: false,
          exitCode,
          durationMs,
          stdout: truncateOutput(String(stdout || '')),
          stderr: truncateOutput(`${String(stderr || '')}${timeoutNote}`.trim() || error.message),
        });
      }
    );
  });
}

function parseNodeTestCounts(output: string): {
  testsTotal?: number;
  testsPassed?: number;
  testsFailed?: number;
} {
  const totalMatch = output.match(/(?:#|ℹ)\s*tests\s+(\d+)/i);
  const passMatch = output.match(/(?:#|ℹ)\s*pass\s+(\d+)/i);
  const failMatch = output.match(/(?:#|ℹ)\s*fail\s+(\d+)/i);

  if (totalMatch || passMatch || failMatch) {
    const testsTotal = totalMatch ? Number(totalMatch[1]) : undefined;
    const testsPassed = passMatch ? Number(passMatch[1]) : undefined;
    const testsFailed = failMatch ? Number(failMatch[1]) : undefined;
    return { testsTotal, testsPassed, testsFailed };
  }

  // Fallback for TAP lines ("ok 1 - ...", "not ok 2 - ...")
  const okMatches = output.match(/^ok \d+/gm);
  const notOkMatches = output.match(/^not ok \d+/gm);
  if (okMatches || notOkMatches) {
    const passed = okMatches ? okMatches.length : 0;
    const failed = notOkMatches ? notOkMatches.length : 0;
    return { testsPassed: passed, testsFailed: failed, testsTotal: passed + failed };
  }

  return {};
}

export async function compileSandboxWorkspace(
  sandboxDir: string,
  files: SolverFile[]
): Promise<SolverExecutionResult> {
  const started = Date.now();
  const jsonErrors: string[] = [];

  for (const file of files) {
    if (file.path.toLowerCase().endsWith('.json')) {
      try {
        JSON.parse(file.content);
      } catch (err) {
        jsonErrors.push(
          `${file.path}: ${err instanceof Error ? err.message : 'Invalid JSON syntax'}`
        );
      }
    }
  }

  if (jsonErrors.length > 0) {
    return {
      runner: 'json-validator',
      commandLabel: 'JSON syntax validation',
      ok: false,
      exitCode: 1,
      durationMs: Date.now() - started,
      stdout: '',
      stderr: jsonErrors.join('\n'),
      compileOk: false,
    };
  }

  const tsFiles = files.filter((f) => /\.(ts|tsx|mts)$/i.test(f.path));
  const jsFiles = files.filter((f) => /\.(js|mjs|cjs)$/i.test(f.path));

  if (tsFiles.length > 0) {
    const tsconfigName = 'tsconfig.automind.check.json';
    const tsconfigPath = resolveConfinedPath(sandboxDir, tsconfigName);
    const tsconfig = {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        jsx: 'react-jsx',
        noEmit: true,
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
        allowImportingTsExtensions: true,
        skipLibCheck: true,
        resolveJsonModule: true,
        strict: false,
        noImplicitAny: false,
        typeRoots: [TYPES_DIR],
        types: ['node'],
      },
      include: tsFiles.map((f) => sanitizeRelativePath(f.path)),
    };
    await fs.writeFile(tsconfigPath, JSON.stringify(tsconfig, null, 2), 'utf8');

    const tscBin = path.join(BIN_DIR, 'tsc');
    const res = await execSafeBinary(tscBin, ['-p', tsconfigName, '--pretty', 'false'], sandboxDir);
    await fs.rm(tsconfigPath, { force: true });

    return {
      runner: 'tsc',
      commandLabel: `tsc --noEmit (${tsFiles.length} TypeScript ${tsFiles.length === 1 ? 'file' : 'files'})`,
      ok: res.ok,
      exitCode: res.exitCode,
      durationMs: res.durationMs,
      stdout: res.stdout,
      stderr: res.stderr,
      compileOk: res.ok,
    };
  }

  if (jsFiles.length > 0) {
    const checkErrors: string[] = [];
    for (const f of jsFiles) {
      const safePath = sanitizeRelativePath(f.path);
      const res = await execSafeBinary(process.execPath, ['--check', safePath], sandboxDir);
      if (!res.ok) {
        checkErrors.push(`${safePath}:\n${res.stderr || res.stdout}`);
      }
    }
    const ok = checkErrors.length === 0;
    return {
      runner: 'node-check',
      commandLabel: `node --check (${jsFiles.length} JS ${jsFiles.length === 1 ? 'file' : 'files'})`,
      ok,
      exitCode: ok ? 0 : 1,
      durationMs: Date.now() - started,
      stdout: ok ? `Syntax check passed for ${jsFiles.length} JavaScript file(s).` : '',
      stderr: checkErrors.join('\n\n'),
      compileOk: ok,
    };
  }

  return {
    runner: 'static-check',
    commandLabel: 'Static file check',
    ok: true,
    exitCode: 0,
    durationMs: Date.now() - started,
    stdout: `Validated ${files.length} workspace file(s).`,
    stderr: '',
    compileOk: true,
  };
}

export async function runSandboxTests(
  sandboxDir: string,
  files: SolverFile[],
  explicitTarget?: string
): Promise<SolverExecutionResult> {
  const testFiles = explicitTarget
    ? [sanitizeRelativePath(explicitTarget)]
    : files.filter((f) => isTestFile(f.path, f.content)).map((f) => sanitizeRelativePath(f.path));

  if (testFiles.length === 0) {
    return {
      runner: 'test-runner',
      commandLabel: 'No test files detected',
      ok: false,
      exitCode: 1,
      durationMs: 0,
      stdout: '',
      stderr: 'No *.test.ts, *.spec.ts, *.test.js, or node:test files were found in this workspace.',
    };
  }

  const hasTs = files.some((f) => /\.(ts|tsx|mts)$/i.test(f.path));
  const tsxBin = path.join(BIN_DIR, 'tsx');
  const bin = hasTs ? tsxBin : process.execPath;
  const args = ['--test', '--test-reporter=spec', ...testFiles];

  const res = await execSafeBinary(bin, args, sandboxDir);
  const combined = `${res.stdout}\n${res.stderr}`;
  const counts = parseNodeTestCounts(combined);

  return {
    runner: hasTs ? 'tsx --test' : 'node --test',
    commandLabel: `${hasTs ? 'tsx' : 'node'} --test ${testFiles.join(' ')}`,
    ok: res.ok && (counts.testsFailed ?? 0) === 0,
    exitCode: res.exitCode,
    durationMs: res.durationMs,
    stdout: res.stdout,
    stderr: res.stderr,
    ...counts,
  };
}

export async function runSandboxScript(
  sandboxDir: string,
  files: SolverFile[],
  explicitTarget?: string
): Promise<SolverExecutionResult> {
  let targetRel = explicitTarget ? sanitizeRelativePath(explicitTarget) : '';
  if (!targetRel) {
    const preferredNames = [
      'index.ts',
      'main.ts',
      'app.ts',
      'src/index.ts',
      'src/main.ts',
      'index.mjs',
      'index.js',
      'main.js',
      'src/index.js',
    ];
    const foundPreferred = files.find((f) =>
      preferredNames.includes(sanitizeRelativePath(f.path).toLowerCase())
    );
    const firstExecutable =
      foundPreferred ||
      files.find((f) => /\.(ts|js|mjs|cjs)$/i.test(f.path) && !isTestFile(f.path, f.content));

    if (!firstExecutable) {
      return {
        runner: 'script-runner',
        commandLabel: 'No executable entrypoint found',
        ok: false,
        exitCode: 1,
        durationMs: 0,
        stdout: '',
        stderr: 'No runnable .ts or .js file found in workspace.',
      };
    }
    targetRel = sanitizeRelativePath(firstExecutable.path);
  }

  const hasTs =
    /\.(ts|tsx|mts)$/i.test(targetRel) || files.some((f) => /\.(ts|tsx|mts)$/i.test(f.path));
  const bin = hasTs ? path.join(BIN_DIR, 'tsx') : process.execPath;
  const res = await execSafeBinary(bin, [targetRel], sandboxDir);

  return {
    runner: hasTs ? 'tsx' : 'node',
    commandLabel: `${hasTs ? 'tsx' : 'node'} ${targetRel}`,
    ok: res.ok,
    exitCode: res.exitCode,
    durationMs: res.durationMs,
    stdout: res.stdout,
    stderr: res.stderr,
  };
}

export async function verifySandboxWorkspace(
  sandboxDir: string,
  files: SolverFile[],
  mode: SolverRunnerKind = 'auto',
  targetFile?: string
): Promise<SolverExecutionResult> {
  if (mode === 'compile') {
    return compileSandboxWorkspace(sandboxDir, files);
  }
  if (mode === 'test') {
    return runSandboxTests(sandboxDir, files, targetFile);
  }
  if (mode === 'run') {
    return runSandboxScript(sandboxDir, files, targetFile);
  }

  // Auto mode: Compile / Typecheck first, then run tests (or executable entrypoint)
  const compileResult = await compileSandboxWorkspace(sandboxDir, files);
  if (!compileResult.ok) {
    return compileResult;
  }

  const hasTests = files.some((f) => isTestFile(f.path, f.content));
  if (hasTests) {
    const testResult = await runSandboxTests(sandboxDir, files);
    return {
      ...testResult,
      compileOk: true,
      durationMs: compileResult.durationMs + testResult.durationMs,
      commandLabel: `${compileResult.commandLabel} && ${testResult.commandLabel}`,
    };
  }

  const hasRunnable = files.some((f) => /\.(ts|js|mjs|cjs)$/i.test(f.path));
  if (hasRunnable) {
    const runResult = await runSandboxScript(sandboxDir, files, targetFile);
    return {
      ...runResult,
      compileOk: true,
      durationMs: compileResult.durationMs + runResult.durationMs,
      commandLabel: `${compileResult.commandLabel} && ${runResult.commandLabel}`,
    };
  }

  return compileResult;
}
