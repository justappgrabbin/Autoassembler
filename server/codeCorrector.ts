import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  CodeAuditReport,
  CodeCorrectPreset,
  CodeCorrectionDiff,
  CodeCorrectionResult,
  CodeDiagnostic,
  EngineRuntimeMode,
  SolverFile,
} from '../src/types/automind.ts';
import {
  createIsolatedSandbox,
  sanitizeRelativePath,
  verifySandboxWorkspace,
} from './assignmentSandbox.ts';
import { runHeadlessAssignment } from './headlessSolver.ts';
import { workspaceStore } from './workspaceStore.ts';

function computeLineDiffStats(before: string, after: string): {
  linesAdded: number;
  linesRemoved: number;
} {
  const bLines = before ? before.split('\n') : [];
  const aLines = after ? after.split('\n') : [];
  const bSet = new Map<string, number>();
  for (const l of bLines) bSet.set(l, (bSet.get(l) || 0) + 1);
  let matched = 0;
  for (const l of aLines) {
    const count = bSet.get(l) || 0;
    if (count > 0) {
      matched++;
      bSet.set(l, count - 1);
    }
  }
  return {
    linesAdded: Math.max(0, aLines.length - matched),
    linesRemoved: Math.max(0, bLines.length - matched),
  };
}

function buildDiffs(beforeFiles: SolverFile[], afterFiles: SolverFile[]): CodeCorrectionDiff[] {
  const beforeMap = new Map(beforeFiles.map((f) => [f.path, f.content]));
  const afterMap = new Map(afterFiles.map((f) => [f.path, f.content]));
  const allPaths = Array.from(new Set([...beforeMap.keys(), ...afterMap.keys()])).sort();
  const diffs: CodeCorrectionDiff[] = [];

  for (const p of allPaths) {
    const before = beforeMap.get(p);
    const after = afterMap.get(p);
    if (before === after) continue;
    if (before === undefined && after !== undefined) {
      const stats = computeLineDiffStats('', after);
      diffs.push({ path: p, action: 'created', before: '', after, ...stats });
    } else if (before !== undefined && after === undefined) {
      const stats = computeLineDiffStats(before, '');
      diffs.push({ path: p, action: 'deleted', before, after: '', ...stats });
    } else if (before !== undefined && after !== undefined) {
      const stats = computeLineDiffStats(before, after);
      diffs.push({ path: p, action: 'modified', before, after, ...stats });
    }
  }
  return diffs;
}

function runStaticChecks(files: SolverFile[]): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];
  const filePathSet = new Set(files.map((f) => f.path));

  for (const file of files) {
    // 1. Validate JSON files
    if (file.path.endsWith('.json')) {
      try {
        JSON.parse(file.content);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid JSON syntax';
        const posMatch = msg.match(/position\s+(\d+)/i);
        let line = 1;
        let column = 1;
        if (posMatch) {
          const offset = Number(posMatch[1]);
          const prefix = file.content.slice(0, offset);
          const lines = prefix.split('\n');
          line = lines.length;
          column = (lines[lines.length - 1]?.length ?? 0) + 1;
        }
        diagnostics.push({
          id: `json_${file.path}_${line}`,
          file: file.path,
          line,
          column,
          severity: 'error',
          source: 'json',
          code: 'JSON_PARSE',
          message: msg,
        });
      }
    }

    // 2. Validate relative imports in TS/JS files
    if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file.path)) {
      const lines = file.content.split('\n');
      const importRegex = /(?:from\s+|import\s*\(\s*)['"](\.[^'"]+)['"]/g;
      lines.forEach((lineText, idx) => {
        let match: RegExpExecArray | null;
        importRegex.lastIndex = 0;
        while ((match = importRegex.exec(lineText)) !== null) {
          const spec = match[1];
          const baseDir = path.posix.dirname(file.path);
          const rawResolved = path.posix.normalize(
            baseDir === '.' ? spec : `${baseDir}/${spec}`
          );
          const candidates = [
            rawResolved,
            `${rawResolved}.ts`,
            `${rawResolved}.tsx`,
            `${rawResolved}.js`,
            `${rawResolved}.jsx`,
            `${rawResolved}.mjs`,
            `${rawResolved}.json`,
            `${rawResolved}/index.ts`,
            `${rawResolved}/index.tsx`,
            `${rawResolved}/index.js`,
            rawResolved.replace(/\.js$/, '.ts'),
            rawResolved.replace(/\.js$/, '.tsx'),
          ];
          if (!candidates.some((c) => filePathSet.has(c))) {
            diagnostics.push({
              id: `imp_${file.path}_${idx + 1}_${spec}`,
              file: file.path,
              line: idx + 1,
              column: match.index + 1,
              severity: 'error',
              source: 'imports',
              code: 'MISSING_IMPORT',
              message: `Relative import "${spec}" does not resolve to any file in the workspace.`,
            });
          }
        }
      });
    }
  }

  return diagnostics;
}

function parseCompilerDiagnostics(output: string, files: SolverFile[]): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];
  const knownFiles = new Set(files.map((f) => f.path));
  const lines = output.split('\n');

  // Match tsc style: path/file.ts(12,5): error TS2304: Cannot find name 'foo'.
  const tscParen = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+(.+)$/;
  // Match colon style: path/file.ts:12:5 - error TS2304: ...
  const tscColon = /^(.+?):(\d+):(\d+)\s*-\s*(error|warning)\s+(TS\d+):\s+(.+)$/;
  // Match node/syntax stack style: file.ts:12
  const runtimeRef = /([a-zA-Z0-9_./-]+\.(?:ts|tsx|js|jsx|mjs|cjs)):(\d+)(?::(\d+))?/;

  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) return;
    const m1 = line.match(tscParen) || line.match(tscColon);
    if (m1) {
      const normalizedPath = m1[1].replace(/^\.\//, '');
      diagnostics.push({
        id: `tsc_${idx}_${m1[5]}`,
        file: normalizedPath,
        line: Number(m1[2]) || 1,
        column: Number(m1[3]) || 1,
        severity: m1[4] === 'warning' ? 'warning' : 'error',
        source: 'typescript',
        code: m1[5],
        message: m1[6],
      });
      return;
    }

    if (/SyntaxError|TypeError|ReferenceError|ERR_MODULE_NOT_FOUND|AssertionError/.test(line)) {
      const refMatch = line.match(runtimeRef);
      const matchedFile = refMatch ? refMatch[1].replace(/^.*sandbox-[^/]+\//, '') : files[0]?.path || 'workspace';
      const resolvedFile = knownFiles.has(matchedFile) ? matchedFile : matchedFile.split('/').slice(-2).join('/');
      diagnostics.push({
        id: `rt_${idx}`,
        file: knownFiles.has(resolvedFile) ? resolvedFile : files[0]?.path || 'workspace',
        line: refMatch ? Number(refMatch[2]) || 1 : 1,
        column: refMatch && refMatch[3] ? Number(refMatch[3]) || 1 : 1,
        severity: 'error',
        source: 'runtime',
        message: line.slice(0, 260),
      });
    }
  });

  return diagnostics;
}

export async function auditWorkspaceCode(files: SolverFile[]): Promise<CodeAuditReport> {
  const started = Date.now();
  const staticDiagnostics = runStaticChecks(files);

  if (files.length === 0) {
    return {
      checkedAt: new Date().toISOString(),
      fileCount: 0,
      compileOk: true,
      testsOk: null,
      commandLabel: 'No files loaded',
      durationMs: Date.now() - started,
      diagnostics: [],
      stdout: '',
      stderr: '',
    };
  }

  let sandbox: Awaited<ReturnType<typeof createIsolatedSandbox>> | null = null;
  try {
    sandbox = await createIsolatedSandbox(files);
    const execRes = await verifySandboxWorkspace(sandbox.sandboxDir, files, 'auto');
    const combinedOutput = `${execRes.stdout || ''}\n${execRes.stderr || ''}`;
    const runtimeDiagnostics = parseCompilerDiagnostics(combinedOutput, files);

    const diagnostics = [...staticDiagnostics, ...runtimeDiagnostics];
    if (!execRes.ok && diagnostics.length === 0) {
      diagnostics.push({
        id: `sandbox_fail_${Date.now()}`,
        file: files[0]?.path || 'workspace',
        line: 1,
        column: 1,
        severity: 'error',
        source: 'tests',
        message: (execRes.stderr || execRes.stdout || 'Sandbox verification failed.').trim().slice(0, 280),
      });
    }

    const hasJsonOrImportErrors = staticDiagnostics.some((d) => d.severity === 'error');
    const compileOk = execRes.ok && !hasJsonOrImportErrors;

    return {
      checkedAt: new Date().toISOString(),
      fileCount: files.length,
      compileOk,
      testsOk: typeof execRes.testsTotal === 'number' ? execRes.ok : execRes.ok,
      commandLabel: execRes.commandLabel,
      durationMs: Date.now() - started,
      diagnostics,
      stdout: execRes.stdout || '',
      stderr: execRes.stderr || '',
      testsPassed: execRes.testsPassed,
      testsTotal: execRes.testsTotal,
    };
  } finally {
    if (sandbox) await sandbox.cleanup().catch(() => {});
  }
}

function deterministicJsonAndFormatFixes(files: SolverFile[], preset: CodeCorrectPreset): {
  files: SolverFile[];
  notes: string[];
} {
  const notes: string[] = [];
  const next = files.map((file) => {
    let content = file.content;

    // Fix common trailing commas & BOM in JSON files deterministically
    if (file.path.endsWith('.json')) {
      const cleaned = content
        .replace(/^\uFEFF/, '')
        .replace(/,\s*([}\]])/g, '$1');
      try {
        const parsed = JSON.parse(cleaned);
        if (cleaned !== content || preset === 'clean-format') {
          content = `${JSON.stringify(parsed, null, 2)}\n`;
          notes.push(`Repaired and formatted JSON in ${file.path}.`);
        }
      } catch {
        // leave unparseable JSON for deeper solver
      }
    } else if (preset === 'clean-format') {
      const normalized = content
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/g, ''))
        .join('\n');
      const withFinalNewline = normalized.endsWith('\n') ? normalized : `${normalized}\n`;
      if (withFinalNewline !== content) {
        content = withFinalNewline;
        notes.push(`Normalized whitespace and line endings in ${file.path}.`);
      }
    }

    return { ...file, content };
  });

  return { files: next, notes };
}

export async function runCodeCorrection(options: {
  files: SolverFile[];
  targetFile?: string;
  preset: CodeCorrectPreset;
  instructions?: string;
  runtimeMode: EngineRuntimeMode;
  apiKey?: string;
}): Promise<CodeCorrectionResult> {
  const started = Date.now();
  const initialFiles = options.files.map((f) => ({ path: f.path, content: f.content }));
  const beforeAudit = await auditWorkspaceCode(initialFiles);
  const notes: string[] = [];

  let workingFiles = initialFiles;

  if (options.runtimeMode === 'llm') {
    const apiKey = (options.apiKey || '').trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new Error(
        'GEMINI_API_KEY is not configured for LLM Code Correction. Switch to Headless (No LLM) mode for deterministic sandbox-verified repairs.'
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    // Up to 2 closed-loop sandbox-grounded passes
    let currentAudit = beforeAudit;
    for (let pass = 1; pass <= 2; pass++) {
      const fileBlocks = workingFiles
        .map((f) => `--- FILE: ${f.path} ---\n${f.content}`)
        .join('\n\n');

      const diagSummary = currentAudit.diagnostics
        .map((d) => `[${d.severity}] ${d.file}:${d.line}:${d.column} (${d.source}) ${d.message}`)
        .join('\n');

      const prompt = [
        'You are a precision Code Correcting Engine. Return ONLY the modified or newly created files needed to satisfy the goal and pass compilation/tests.',
        `Preset: ${options.preset}`,
        options.targetFile ? `Primary focus file: ${options.targetFile}` : '',
        options.instructions?.trim() ? `User instructions: ${options.instructions.trim()}` : '',
        `Current sandbox diagnostics (pass ${pass}):\n${diagSummary || 'No current errors; apply requested improvement cleanly.'}`,
        `Sandbox stderr:\n${(currentAudit.stderr || '').slice(0, 1800)}`,
        `Workspace files:\n${fileBlocks}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              updates: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                  required: ['path', 'content'],
                },
              },
            },
            required: ['summary', 'updates'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}') as {
        summary?: string;
        updates?: Array<{ path?: string; content?: string }>;
      };

      if (parsed.summary) notes.push(`Pass ${pass}: ${parsed.summary}`);

      const map = new Map(workingFiles.map((f) => [f.path, f.content]));
      for (const u of parsed.updates || []) {
        if (typeof u.path !== 'string' || typeof u.content !== 'string') continue;
        try {
          const safe = sanitizeRelativePath(u.path);
          map.set(safe, u.content);
        } catch {
          // ignore unsafe path
        }
      }
      workingFiles = Array.from(map.entries()).map(([p, content]) => ({ path: p, content }));
      currentAudit = await auditWorkspaceCode(workingFiles);
      if (currentAudit.compileOk && currentAudit.diagnostics.every((d) => d.severity !== 'error')) {
        break;
      }
    }

    const diffs = buildDiffs(initialFiles, workingFiles);
    const verified =
      currentAudit.compileOk && currentAudit.diagnostics.every((d) => d.severity !== 'error');

    return {
      runtimeMode: 'llm',
      preset: options.preset,
      verified,
      summary: verified
        ? `LLM Code Corrector verified clean build (${diffs.length} file(s) updated).`
        : `LLM Code Corrector applied ${diffs.length} file update(s); ${currentAudit.diagnostics.length} diagnostic(s) remain.`,
      notes,
      beforeAudit,
      afterAudit: currentAudit,
      diffs,
      finalFiles: workingFiles,
      durationMs: Date.now() - started,
    };
  }

  // Headless (Zero-LLM) deterministic correction path
  const prelim = deterministicJsonAndFormatFixes(workingFiles, options.preset);
  workingFiles = prelim.files;
  notes.push(...prelim.notes);

  const midAudit = await auditWorkspaceCode(workingFiles);
  const needsSolver =
    !midAudit.compileOk ||
    midAudit.diagnostics.some((d) => d.severity === 'error') ||
    options.preset === 'fix-errors' ||
    options.preset === 'add-tests' ||
    Boolean(options.instructions?.trim());

  if (needsSolver && workingFiles.length > 0) {
    const sharedLearned = workspaceStore.listVerifiedLearnedSolutions();
    const assignmentText = [
      options.instructions?.trim() || `Correct errors (${options.preset}) and verify workspace`,
      options.targetFile ? `Focus file: ${options.targetFile}` : '',
    ]
      .filter(Boolean)
      .join(' — ');

    const solverRes = await runHeadlessAssignment(
      {
        assignment: assignmentText,
        files: workingFiles,
        verifyMode: 'auto',
        maxIterations: 4,
        learnedSolutions: sharedLearned,
      },
      () => {}
    );

    if (solverRes.finalFiles.length > 0) {
      workingFiles = solverRes.finalFiles;
    }
    if (solverRes.summary) {
      notes.push(solverRes.summary);
    }
  }

  const afterAudit = await auditWorkspaceCode(workingFiles);
  const diffs = buildDiffs(initialFiles, workingFiles);
  const verified =
    afterAudit.compileOk && afterAudit.diagnostics.every((d) => d.severity !== 'error');

  return {
    runtimeMode: 'headless',
    preset: options.preset,
    verified,
    summary: verified
      ? diffs.length > 0
        ? `Headless Code Corrector fixed and verified ${diffs.length} file(s) with zero LLM calls.`
        : 'Headless Code Corrector audited the workspace — all checks pass cleanly.'
      : `Headless Code Corrector completed (${diffs.length} file(s) updated); ${afterAudit.diagnostics.length} diagnostic(s) still require review.`,
    notes,
    beforeAudit,
    afterAudit,
    diffs,
    finalFiles: workingFiles,
    durationMs: Date.now() - started,
  };
}
