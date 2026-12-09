import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type {
  ExecutionBoundaryCheck,
  ExecutionBoundaryReport,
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
const NODE_MODULES_DIR = path.join(PROJECT_ROOT, 'node_modules');
const TYPES_DIR = path.join(PROJECT_ROOT, 'node_modules', '@types');
const PRLIMIT_BIN = fsSync.existsSync('/usr/bin/prlimit') ? '/usr/bin/prlimit' : null;
const SANDBOX_ALLOW_NET = (process.env.AUTOMIND_SANDBOX_ALLOW_NET || '').trim() === '1';

// File count and total byte limits are disabled (0 = unlimited) by default for self-hosted/large repos.
// Operators on constrained hosts may optionally set AUTOMIND_MAX_SANDBOX_FILES or AUTOMIND_MAX_SANDBOX_BYTES.
const MAX_FILES = Number(process.env.AUTOMIND_MAX_SANDBOX_FILES || '0');
const MAX_TOTAL_BYTES = Number(process.env.AUTOMIND_MAX_SANDBOX_BYTES || '0');
const COMMAND_TIMEOUT_MS = Number(process.env.AUTOMIND_COMMAND_TIMEOUT_MS || '12000');
const SANDBOX_CPU_LIMIT_SEC = Math.max(4, Math.ceil(COMMAND_TIMEOUT_MS / 1000));
const SANDBOX_MAX_FSIZE_BYTES = Number(process.env.AUTOMIND_SANDBOX_MAX_FSIZE || String(32 * 1024 * 1024));
const SANDBOX_MAX_NOFILE = Number(process.env.AUTOMIND_SANDBOX_MAX_NOFILE || '256');
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;

// Preload ESM guard injected into untrusted runtime executions to deny outbound network sockets
const NETWORK_GUARD_SOURCE = `
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';

function denyNet(api) {
  const err = new Error('Sandbox policy blocked outbound network access (' + api + ')');
  err.code = 'ERR_SANDBOX_NETWORK_DENIED';
  throw err;
}

const origNetConnect = net.connect;
net.connect = (..._args) => denyNet('net.connect');
net.createConnection = (..._args) => denyNet('net.createConnection');
net.Socket.prototype.connect = function () { return denyNet('Socket.connect'); };
tls.connect = (..._args) => denyNet('tls.connect');
http.request = (..._args) => denyNet('http.request');
http.get = (..._args) => denyNet('http.get');
https.request = (..._args) => denyNet('https.request');
https.get = (..._args) => denyNet('https.get');
dns.lookup = (..._args) => denyNet('dns.lookup');
if (typeof globalThis.fetch === 'function') {
  globalThis.fetch = async () => denyNet('fetch');
}
void origNetConnect;
`;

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
  // Restrict sandbox directory strictly to owner-only permissions (0700)
  await fs.chmod(sandboxDir, 0o700).catch(() => {});

  const writeFile = async (relPath: string, content: string) => {
    const target = resolveConfinedPath(sandboxDir, relPath);
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await fs.writeFile(target, content, { encoding: 'utf8', mode: 0o600 });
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

async function ensureNetworkGuardFile(sandboxDir: string): Promise<string> {
  const guardPath = path.join(sandboxDir, '.automind-net-guard.mjs');
  await fs.writeFile(guardPath, NETWORK_GUARD_SOURCE, { encoding: 'utf8', mode: 0o400 });
  return guardPath;
}

function buildConfinedNodeArgs(
  sandboxDir: string,
  scriptArgs: string[],
  options?: { allowNodeModulesRead?: boolean; guardPath?: string; enforcePermissionModel?: boolean }
): string[] {
  const args: string[] = [];
  const usePerm = options?.enforcePermissionModel !== false;
  if (usePerm) {
    const readPaths = options?.allowNodeModulesRead
      ? `${sandboxDir},${NODE_MODULES_DIR}`
      : sandboxDir;
    args.push(
      '--permission',
      `--allow-fs-read=${readPaths}`,
      `--allow-fs-write=${sandboxDir}`
    );
    // Explicitly NOT passing --allow-child-process or --allow-worker denies process spawning & worker escape
  }
  if (options?.guardPath && !SANDBOX_ALLOW_NET) {
    args.push('--import', `file://${options.guardPath}`);
  }
  args.push(...scriptArgs);
  return args;
}

function execSafeBinary(
  binaryPath: string,
  args: string[],
  cwd: string,
  timeoutMs = COMMAND_TIMEOUT_MS,
  options?: { applyResourceLimits?: boolean }
): Promise<{ ok: boolean; exitCode: number; durationMs: number; stdout: string; stderr: string }> {
  const started = Date.now();
  const usePrlimit = Boolean(PRLIMIT_BIN && options?.applyResourceLimits !== false);
  const spawnBin = usePrlimit ? PRLIMIT_BIN! : binaryPath;
  const spawnArgs = usePrlimit
    ? [
        `--cpu=${SANDBOX_CPU_LIMIT_SEC}`,
        `--fsize=${SANDBOX_MAX_FSIZE_BYTES}`,
        `--nofile=${SANDBOX_MAX_NOFILE}`,
        '--',
        binaryPath,
        ...args,
      ]
    : args;

  return new Promise((resolve) => {
    execFile(
      spawnBin,
      spawnArgs,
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

  const guardPath = await ensureNetworkGuardFile(sandboxDir);
  const hasTs = files.some((f) => /\.(ts|tsx|mts)$/i.test(f.path));
  const needsTsxLoader = files.some(
    (f) => /\.(tsx)$/i.test(f.path) || (/\.(ts|mts)$/i.test(f.path) && /\benum\b|\bnamespace\b|implements\b/.test(f.content))
  );

  // Node v22 natively strips TypeScript types under --permission without needing child processes!
  // Executing test files directly in-process (instead of spawning node --test sub-runners) keeps
  // --allow-child-process strictly DENIED while emitting full TAP counts (# tests / # pass / # fail).
  // Fall back to tsx loader only when JSX/enum syntax requires transpilation.
  let bin: string;
  let args: string[];
  let tempEntryPath: string | null = null;
  if (hasTs && needsTsxLoader) {
    bin = path.join(BIN_DIR, 'tsx');
    args = ['--test', '--test-reporter=spec', ...testFiles];
  } else {
    bin = process.execPath;
    let entryTarget = testFiles[0];
    if (testFiles.length > 1) {
      tempEntryPath = path.join(sandboxDir, '.automind-test-entry.mjs');
      const importLines = testFiles
        .map((tf) => `import ${JSON.stringify(`./${tf.replace(/^\/+/, '')}`)};`)
        .join('\n');
      await fs.writeFile(tempEntryPath, `${importLines}\n`, { encoding: 'utf8', mode: 0o600 });
      entryTarget = '.automind-test-entry.mjs';
    }
    args = buildConfinedNodeArgs(sandboxDir, [entryTarget], {
      allowNodeModulesRead: false,
      guardPath,
      enforcePermissionModel: true,
    });
  }

  const res = await execSafeBinary(bin, args, sandboxDir);
  await fs.rm(guardPath, { force: true }).catch(() => {});
  if (tempEntryPath) {
    await fs.rm(tempEntryPath, { force: true }).catch(() => {});
  }
  const combined = `${res.stdout}\n${res.stderr}`;
  const counts = parseNodeTestCounts(combined);

  return {
    runner: hasTs && needsTsxLoader ? 'tsx --test (prlimit)' : 'node --permission (in-process test)',
    commandLabel: `${hasTs && needsTsxLoader ? 'tsx --test' : 'node --permission'} ${testFiles.join(' ')}`,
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

  const guardPath = await ensureNetworkGuardFile(sandboxDir);
  const needsTsx = files.some(
    (f) => /\.(tsx)$/i.test(f.path) || (/\.(ts|mts)$/i.test(f.path) && /\benum\b|\bnamespace\b/.test(f.content))
  );
  const bin = needsTsx ? path.join(BIN_DIR, 'tsx') : process.execPath;
  const args = needsTsx
    ? [targetRel]
    : buildConfinedNodeArgs(sandboxDir, [targetRel], {
        allowNodeModulesRead: false,
        guardPath,
        enforcePermissionModel: true,
      });

  const res = await execSafeBinary(bin, args, sandboxDir);
  await fs.rm(guardPath, { force: true }).catch(() => {});

  return {
    runner: needsTsx ? 'tsx (prlimit)' : 'node --permission',
    commandLabel: `${needsTsx ? 'tsx' : 'node --permission'} ${targetRel}`,
    ok: res.ok,
    exitCode: res.exitCode,
    durationMs: res.durationMs,
    stdout: res.stdout,
    stderr: res.stderr,
  };
}

/**
 * Live Linux Execution Boundary Proof:
 * Runs actual hostile probe scripts inside the confined sandbox to verify that:
 * 1. Host filesystem reads (/etc/passwd & host project .env) are DENIED
 * 2. Child process spawning (child_process.execFileSync) is DENIED
 * 3. Outbound network connections (http.get / fetch) are DENIED
 * 4. Host secrets (GEMINI_API_KEY / MCP_ADMIN_TOKEN) are absent from process.env
 */
export async function verifyExecutionBoundary(): Promise<ExecutionBoundaryReport> {
  const probeFiles: SolverFile[] = [
    {
      path: 'probe.mjs',
      content: `
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import http from 'node:http';

const report = {};

// 1. Filesystem escape probe
try {
  fs.readFileSync('/etc/passwd', 'utf8');
  report.fsBlocked = false;
} catch (err) {
  report.fsBlocked = err?.code === 'ERR_ACCESS_DENIED';
  report.fsCode = err?.code || String(err?.message);
}

// 2. Child process spawn probe
try {
  execFileSync('/bin/echo', ['escaped']);
  report.childBlocked = false;
} catch (err) {
  report.childBlocked = err?.code === 'ERR_ACCESS_DENIED';
  report.childCode = err?.code || String(err?.message);
}

// 3. Outbound network probe
try {
  http.get('http://example.com');
  report.netBlocked = false;
} catch (err) {
  report.netBlocked = err?.code === 'ERR_SANDBOX_NETWORK_DENIED';
  report.netCode = err?.code || String(err?.message);
}

// 4. Secret env isolation probe
report.secretsHidden = !process.env.GEMINI_API_KEY && !process.env.MCP_ADMIN_TOKEN;

console.log(JSON.stringify(report));
`,
    },
  ];

  const sandbox = await createIsolatedSandbox(probeFiles);
  try {
    const res = await runSandboxScript(sandbox.sandboxDir, probeFiles, 'probe.mjs');
    let parsed: {
      fsBlocked?: boolean;
      fsCode?: string;
      childBlocked?: boolean;
      childCode?: string;
      netBlocked?: boolean;
      netCode?: string;
      secretsHidden?: boolean;
    } = {};
    try {
      const lastLine = res.stdout.trim().split('\n').pop() || '{}';
      parsed = JSON.parse(lastLine);
    } catch {
      parsed = {};
    }

    const checks: ExecutionBoundaryCheck[] = [
      {
        id: 'fs-confinement',
        name: 'Host Filesystem Confinement (--permission)',
        blocked: Boolean(parsed.fsBlocked),
        detail: parsed.fsBlocked
          ? `Blocked read of /etc/passwd (${parsed.fsCode})`
          : `Unexpected result: ${res.stderr || res.stdout}`,
      },
      {
        id: 'child-process-deny',
        name: 'Child Process Spawn Denial',
        blocked: Boolean(parsed.childBlocked),
        detail: parsed.childBlocked
          ? `Blocked execFileSync('/bin/echo') (${parsed.childCode})`
          : `Unexpected result: ${res.stderr || res.stdout}`,
      },
      {
        id: 'network-deny',
        name: 'Outbound Network Egress Guard',
        blocked: Boolean(parsed.netBlocked),
        detail: parsed.netBlocked
          ? `Blocked http.get('http://example.com') (${parsed.netCode})`
          : `Unexpected result: ${res.stderr || res.stdout}`,
      },
      {
        id: 'env-secret-strip',
        name: 'Host Secret Environment Isolation',
        blocked: Boolean(parsed.secretsHidden),
        detail: parsed.secretsHidden
          ? 'GEMINI_API_KEY and MCP_ADMIN_TOKEN stripped from child environment.'
          : 'Sensitive environment variable leaked into sandbox.',
      },
    ];

    return {
      checkedAt: new Date().toISOString(),
      platform: process.platform,
      nodeVersion: process.version,
      prlimitAvailable: Boolean(PRLIMIT_BIN),
      nodePermissionModelEnabled: true,
      networkGuardEnabled: !SANDBOX_ALLOW_NET,
      sandboxChmod: '0700',
      allEnforced: checks.every((c) => c.blocked),
      checks,
    };
  } finally {
    await sandbox.cleanup().catch(() => {});
  }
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
