import { GoogleGenAI, Type } from '@google/genai';
import type {
  LearnedSolution,
  SolverDependencyInfo,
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
  sanitizeRelativePath,
  verifySandboxWorkspace,
} from './assignmentSandbox.ts';

export interface SolverRunInput {
  assignment: string;
  files: SolverFile[];
  verifyMode?: SolverRunnerKind;
  targetFile?: string;
  maxIterations?: number;
  learnedSolutions?: LearnedSolution[];
}

export type SolverEventEmitter = (event: SolverStepEvent) => void;

function parseJsonResponse<T>(rawText: string | undefined, fallbackMsg: string): T {
  if (!rawText || !rawText.trim()) {
    throw new Error(fallbackMsg);
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    return JSON.parse(cleaned) as T;
  }
}

function matchLearnedSolutions(
  assignment: string,
  files: SolverFile[],
  baselineError: string,
  solutions: LearnedSolution[]
): LearnedSolution[] {
  if (!Array.isArray(solutions) || solutions.length === 0) return [];
  const haystack = [
    assignment,
    baselineError,
    ...files.map((f) => f.path),
  ]
    .join(' ')
    .toLowerCase();

  const words = new Set(
    haystack
      .replace(/[^a-z0-9_.-]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3)
  );

  const scored = solutions
    .map((sol) => {
      const tokens = [
        sol.title,
        sol.problemPattern,
        sol.errorSignature,
        ...(sol.tags || []),
      ]
        .join(' ')
        .toLowerCase()
        .replace(/[^a-z0-9_.-]+/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3);

      let score = 0;
      for (const tok of new Set(tokens)) {
        if (words.has(tok)) score += 2;
        else if (haystack.includes(tok)) score += 1;
      }
      return { sol, score };
    })
    .filter((entry) => entry.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  return scored.map((s) => s.sol);
}

function formatFilesForPrompt(files: SolverFile[], maxTotalChars = 48_000): string {
  let used = 0;
  const blocks: string[] = [];
  for (const f of files) {
    if (used >= maxTotalChars) break;
    const content = f.content || '';
    const allowed = Math.min(content.length, 10_000, maxTotalChars - used);
    const slice = content.slice(0, allowed);
    const truncated = content.length > allowed ? '\n/* ... truncated ... */' : '';
    blocks.push(`### FILE: ${f.path}\n\`\`\`\n${slice}${truncated}\n\`\`\``);
    used += allowed;
  }
  return blocks.join('\n\n');
}

function formatDependenciesForPrompt(deps: SolverDependencyInfo[]): string {
  return deps
    .map((d) => {
      const imp = d.imports.length > 0 ? `imports=[${d.imports.join(', ')}]` : 'imports=[]';
      const exp = d.exports.length > 0 ? `exports=[${d.exports.join(', ')}]` : 'exports=[]';
      return `- ${d.path} (${d.language}, ${d.lines} lines${d.isTest ? ', TEST' : ''}) ${imp} ${exp}`;
    })
    .join('\n');
}

const UNDERSTAND_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    architectureSummary: {
      type: Type.STRING,
      description: 'Concise summary of how files relate, depend on each other, and what the codebase does.',
    },
    functionalRequirements: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Concrete functional requirements extracted from the assignment and tests.',
    },
    plannedOperations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Ordered sequence of engineering operations needed to solve and verify the assignment.',
    },
    reusedMemoryIds: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'IDs of any provided learned solutions that directly apply to this task.',
    },
  },
  required: ['architectureSummary', 'functionalRequirements', 'plannedOperations', 'reusedMemoryIds'],
};

const COMPOSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    diagnosis: {
      type: Type.STRING,
      description: 'Exact root cause of the current error or unmet requirement, naming specific files and symbols.',
    },
    planSummary: {
      type: Type.STRING,
      description: 'Brief plain-language summary of the exact code changes being applied in this iteration.',
    },
    alreadySatisfied: {
      type: Type.BOOLEAN,
      description:
        'True ONLY if the latest compile & test verification succeeded AND all assignment requirements are already fully met with no edits needed.',
    },
    operations: {
      type: Type.ARRAY,
      description: 'Complete file modifications or creations required to fix the error or satisfy the assignment.',
      items: {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            enum: ['write_file', 'delete_file'],
          },
          path: {
            type: Type.STRING,
            description: 'Relative path inside the project (e.g. "src/scheduler.ts" or "math.test.ts").',
          },
          content: {
            type: Type.STRING,
            description:
              'For write_file: the COMPLETE, runnable file contents with zero ellipsis or truncation.',
          },
          rationale: {
            type: Type.STRING,
            description: 'Why this specific file change is necessary.',
          },
        },
        required: ['action', 'path', 'rationale'],
      },
    },
  },
  required: ['diagnosis', 'planSummary', 'alreadySatisfied', 'operations'],
};

const LEARN_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description: 'Short reusable pattern name (4-8 words).',
    },
    problemPattern: {
      type: Type.STRING,
      description: 'General description of the coding problem or bug class solved.',
    },
    errorSignature: {
      type: Type.STRING,
      description: 'Key compiler, runtime, or assertion failure signature that triggers this lesson.',
    },
    fixStrategy: {
      type: Type.STRING,
      description: 'Concise reusable fix strategy that can be applied on future assignments.',
    },
    tags: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3-5 lowercase domain/technical tags.',
    },
  },
  required: ['title', 'problemPattern', 'errorSignature', 'fixStrategy', 'tags'],
};

export async function runAutonomousAssignment(
  input: SolverRunInput,
  apiKey: string,
  emit: SolverEventEmitter,
  signal?: AbortSignal
): Promise<SolverRunSummary> {
  const startedAt = new Date().toISOString();
  const startWall = Date.now();
  const startCpu = process.cpuUsage();
  const runId = `llm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const maxIterations = Math.min(Math.max(Number(input.maxIterations) || 4, 1), 6);
  const verifyMode: SolverRunnerKind = input.verifyMode || 'auto';
  const assignment = input.assignment.trim();

  // Normalize incoming files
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
  const makeEvent = (
    capability: SolverStepEvent['capability'],
    status: SolverStepEvent['status'],
    iteration: number,
    title: string,
    detail: string,
    extra?: Partial<SolverStepEvent>
  ): SolverStepEvent => ({
    id: `step_${Date.now()}_${++stepSeq}`,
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
      if (signal?.aborted) {
        throw new Error('Assignment run was stopped by user.');
      }
    };

    // 1. READ
    checkAborted();
    const deps = inspectWorkspaceFiles(getCurrentFiles());
    const testCount = deps.filter((d) => d.isTest).length;
    const totalLines = deps.reduce((sum, d) => sum + d.lines, 0);
    emit(
      makeEvent(
        'read',
        'passed',
        0,
        `Inspected ${deps.length} project ${deps.length === 1 ? 'file' : 'files'}`,
        `Loaded ${totalLines} total lines into an isolated workspace (${testCount} test ${testCount === 1 ? 'file' : 'files'} detected).`,
        { dependencies: deps }
      )
    );

    // 2. INITIAL EXECUTE & VERIFY (baseline observation)
    checkAborted();
    emit(
      makeEvent(
        'execute',
        'running',
        0,
        'Running baseline compile & verification checks',
        'Executing actual compiler and test suite before applying any edits.'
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
          ? `Baseline check passed (${lastExec.durationMs}ms)`
          : `Baseline check failed (exit ${lastExec.exitCode})`,
        lastExec.ok
          ? `${lastExec.commandLabel} passed before edits.`
          : `${lastExec.commandLabel} reported errors that will be diagnosed.`,
        { execution: lastExec }
      )
    );

    // 3. UNDERSTAND (dependency relationships + requirements + learned memory matching)
    checkAborted();
    const matchedMemory = matchLearnedSolutions(
      assignment,
      getCurrentFiles(),
      `${lastExec.stderr}\n${lastExec.stdout}`,
      input.learnedSolutions || []
    );

    emit(
      makeEvent(
        'understand',
        'running',
        0,
        'Mapping dependencies, requirements, and learned memory',
        matchedMemory.length > 0
          ? `Analyzing code relationships with ${matchedMemory.length} matching learned solution${matchedMemory.length === 1 ? '' : 's'}.`
          : 'Analyzing file relationships and functional requirements.'
      )
    );

    const memoryBlock =
      matchedMemory.length > 0
        ? matchedMemory
            .map(
              (m) =>
                `- id="${m.id}" title="${m.title}"\n  pattern: ${m.problemPattern}\n  error: ${m.errorSignature}\n  strategy: ${m.fixStrategy}`
            )
            .join('\n')
        : '(none)';

    const understandPrompt = [
      `CODING ASSIGNMENT:\n${assignment}`,
      `\nPROJECT STRUCTURE & DEPENDENCIES:\n${formatDependenciesForPrompt(deps)}`,
      `\nBASELINE EXECUTION RESULT (${lastExec.commandLabel}, exit ${lastExec.exitCode}):\nSTDOUT:\n${lastExec.stdout || '(empty)'}\nSTDERR:\n${lastExec.stderr || '(empty)'}`,
      `\nRELEVANT LEARNED SOLUTIONS FROM PAST RUNS:\n${memoryBlock}`,
      `\nSOURCE FILES:\n${formatFilesForPrompt(getCurrentFiles(), 28_000)}`,
    ].join('\n');

    const understandResp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: understandPrompt,
      config: {
        systemInstruction:
          'You are a senior software engineer analyzing a real codebase for a coding assignment. Identify file relationships, functional requirements, and concrete operations needed to pass real compilation and tests.',
        responseMimeType: 'application/json',
        responseSchema: UNDERSTAND_SCHEMA,
      },
    });

    const understanding = parseJsonResponse<{
      architectureSummary: string;
      functionalRequirements: string[];
      plannedOperations: string[];
      reusedMemoryIds: string[];
    }>(understandResp.text, 'Failed to parse project understanding response.');

    const reusedSolutionIds = (understanding.reusedMemoryIds || []).filter((id) =>
      matchedMemory.some((m) => m.id === id)
    );

    const understandDetail = [
      understanding.architectureSummary,
      understanding.functionalRequirements?.length
        ? `Requirements: ${understanding.functionalRequirements.join(' · ')}`
        : '',
      understanding.plannedOperations?.length
        ? `Plan: ${understanding.plannedOperations.join(' → ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    emit(
      makeEvent(
        'understand',
        'passed',
        0,
        reusedSolutionIds.length > 0
          ? `Mapped requirements & matched ${reusedSolutionIds.length} learned solution${reusedSolutionIds.length === 1 ? '' : 's'}`
          : 'Mapped relationships & execution plan',
        understandDetail,
        { dependencies: deps, reusedSolutionIds }
      )
    );

    // 4. ITERATIVE CLOSED LOOP: Diagnose -> Compose -> Execute -> Verify -> Correct
    let verified = false;
    let iterationsUsed = 0;
    const iterationHistory: string[] = [];
    let firstErrorSignature = `${lastExec.stderr}\n${lastExec.stdout}`.trim().slice(0, 600);
    let lastDiagnosis = '';

    for (let iter = 1; iter <= maxIterations; iter++) {
      checkAborted();
      iterationsUsed = iter;

      const phaseCap = iter === 1 ? 'diagnose' : 'correct';
      emit(
        makeEvent(
          phaseCap,
          'running',
          iter,
          iter === 1
            ? 'Diagnosing root cause & composing operations'
            : `Correction cycle ${iter} of ${maxIterations}`,
          iter === 1
            ? 'Examining actual compiler/test output and source code to pinpoint root causes.'
            : 'Using the latest failure output to refine and repair the implementation.'
        )
      );

      const composePrompt = [
        `CODING ASSIGNMENT:\n${assignment}`,
        `\nITERATION: ${iter} of ${maxIterations}`,
        `\nUNDERSTANDING SUMMARY:\n${understanding.architectureSummary}`,
        `\nREQUIREMENTS:\n${(understanding.functionalRequirements || []).map((r) => `- ${r}`).join('\n')}`,
        reusedSolutionIds.length > 0
          ? `\nREUSED LEARNED SOLUTIONS:\n${matchedMemory
              .filter((m) => reusedSolutionIds.includes(m.id))
              .map((m) => `- ${m.title}: ${m.fixStrategy}`)
              .join('\n')}`
          : '',
        iterationHistory.length > 0
          ? `\nPREVIOUS ATTEMPTS:\n${iterationHistory.join('\n')}`
          : '',
        `\nLATEST ACTUAL EXECUTION RESULT:\nCommand: ${lastExec.commandLabel}\nExit Code: ${lastExec.exitCode}\nDuration: ${lastExec.durationMs}ms\nSTDOUT:\n${lastExec.stdout || '(empty)'}\nSTDERR:\n${lastExec.stderr || '(empty)'}`,
        `\nCURRENT SOURCE FILES:\n${formatFilesForPrompt(getCurrentFiles(), 44_000)}`,
      ]
        .filter(Boolean)
        .join('\n');

      const composeResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: composePrompt,
        config: {
          systemInstruction: `You are an autonomous software engineer running inside a real compile-and-test verification loop.
Rules:
1. Diagnose the exact root cause from the real compiler/test output and source code.
2. Never cheat by weakening or deleting assertions in existing test files unless the assignment explicitly asks to change tests. Fix the implementation code!
3. If the assignment has no tests yet and asks to implement/fix behavior, you may also add a real node:test file (*.test.ts or *.test.js using "import test from 'node:test'; import assert from 'node:assert/strict';") to verify the implementation.
4. Every write_file operation MUST include the COMPLETE file content (never truncate or use "// ...").
5. Only set alreadySatisfied=true if the latest execution already exited with code 0 AND every requirement in the assignment is completely fulfilled.`,
          responseMimeType: 'application/json',
          responseSchema: COMPOSE_SCHEMA,
        },
      });

      const decision = parseJsonResponse<{
        diagnosis: string;
        planSummary: string;
        alreadySatisfied: boolean;
        operations: Array<{
          action: 'write_file' | 'delete_file';
          path: string;
          content?: string;
          rationale: string;
        }>;
      }>(composeResp.text, 'Failed to parse diagnosis and code composition response.');

      lastDiagnosis = decision.diagnosis || 'Completed code analysis.';
      emit(
        makeEvent(
          phaseCap,
          'passed',
          iter,
          iter === 1 ? 'Root cause diagnosed' : `Correction strategy ${iter} prepared`,
          `${decision.diagnosis}\n${decision.planSummary}`.trim()
        )
      );

      if (decision.alreadySatisfied && lastExec.ok && (!decision.operations || decision.operations.length === 0)) {
        verified = true;
        break;
      }

      // COMPOSE: Apply file edits inside isolated sandbox
      const iterDiffs: SolverFileDiff[] = [];
      const ops = Array.isArray(decision.operations) ? decision.operations : [];

      if (ops.length === 0 && lastExec.ok) {
        verified = true;
        break;
      }

      if (ops.length === 0) {
        iterationHistory.push(
          `Iteration ${iter}: No file edits were proposed while exitCode=${lastExec.exitCode}.`
        );
        continue;
      }

      for (const op of ops) {
        const safePath = sanitizeRelativePath(op.path);
        const existing = currentFileMap.get(safePath);

        if (op.action === 'delete_file') {
          await sandbox.deleteFile(safePath);
          if (existing) {
            iterDiffs.push(computeFileDiff(safePath, existing.content, undefined));
            currentFileMap.delete(safePath);
          }
        } else if (op.action === 'write_file' && typeof op.content === 'string') {
          await sandbox.writeFile(safePath, op.content);
          iterDiffs.push(computeFileDiff(safePath, existing?.content, op.content));
          currentFileMap.set(safePath, {
            path: safePath,
            content: op.content,
            pieceId: existing?.pieceId,
          });
        }
      }

      const addedTotal = iterDiffs.reduce((s, d) => s + d.linesAdded, 0);
      const removedTotal = iterDiffs.reduce((s, d) => s + d.linesRemoved, 0);
      emit(
        makeEvent(
          'compose',
          'passed',
          iter,
          `Composed ${iterDiffs.length} file ${iterDiffs.length === 1 ? 'change' : 'changes'} (+${addedTotal} / -${removedTotal})`,
          iterDiffs
            .map((d) => `${d.action}: ${d.path} (+${d.linesAdded}/-${d.linesRemoved})`)
            .join(' · '),
          { diffs: iterDiffs }
        )
      );

      // EXECUTE & VERIFY
      checkAborted();
      emit(
        makeEvent(
          'execute',
          'running',
          iter,
          `Executing build & tests (cycle ${iter})`,
          'Compiling modified files and running real verification checks.'
        )
      );

      lastExec = await verifySandboxWorkspace(
        sandbox.sandboxDir,
        getCurrentFiles(),
        verifyMode,
        input.targetFile
      );

      if (!firstErrorSignature && !lastExec.ok) {
        firstErrorSignature = `${lastExec.stderr}\n${lastExec.stdout}`.trim().slice(0, 600);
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
            ? `Verified on cycle ${iter} (${testSummary})`
            : `Verification failed on cycle ${iter} (${testSummary})`,
          `${lastExec.commandLabel} finished in ${lastExec.durationMs}ms.`,
          { execution: lastExec }
        )
      );

      iterationHistory.push(
        `Iteration ${iter}: ${decision.planSummary} -> ${lastExec.ok ? 'PASSED' : `FAILED (exit ${lastExec.exitCode})`}`
      );

      if (lastExec.ok) {
        verified = true;
        break;
      }
    }

    // Compute net diffs from initial state to final state
    const allDiffs: SolverFileDiff[] = [];
    const seenPaths = new Set<string>([...initialFileMap.keys(), ...currentFileMap.keys()]);
    for (const filePath of seenPaths) {
      const before = initialFileMap.get(filePath);
      const after = currentFileMap.get(filePath)?.content;
      if (before !== after) {
        allDiffs.push(computeFileDiff(filePath, before, after));
      }
    }

    // 5. LEARN (extract reusable solution memory if verified and changes were made)
    let learnedSolution: LearnedSolution | undefined;
    if (verified && allDiffs.length > 0) {
      checkAborted();
      emit(
        makeEvent(
          'learn',
          'running',
          iterationsUsed,
          'Distilling verified solution into reusable memory',
          'Recording root cause signature and verified repair strategy for future assignments.'
        )
      );

      try {
        const learnPrompt = [
          `ASSIGNMENT:\n${assignment}`,
          `\nINITIAL ERROR SIGNATURE:\n${firstErrorSignature || '(none)'}`,
          `\nFINAL DIAGNOSIS:\n${lastDiagnosis}`,
          `\nMODIFIED FILES:\n${allDiffs.map((d) => `${d.action} ${d.path} (+${d.linesAdded}/-${d.linesRemoved})`).join('\n')}`,
          `\nVERIFICATION:\n${lastExec.commandLabel} (${lastExec.testsPassed ?? 0}/${lastExec.testsTotal ?? 0} tests passed, ${lastExec.durationMs}ms)`,
        ].join('\n');

        const learnResp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: learnPrompt,
          config: {
            systemInstruction:
              'Distill a verified software engineering fix into a concise, generalizable reusable solution memory entry.',
            responseMimeType: 'application/json',
            responseSchema: LEARN_SCHEMA,
          },
        });

        const parsedLesson = parseJsonResponse<{
          title: string;
          problemPattern: string;
          errorSignature: string;
          fixStrategy: string;
          tags: string[];
        }>(learnResp.text, 'Could not parse learned lesson.');

        learnedSolution = {
          id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: parsedLesson.title || 'Verified Repair Pattern',
          problemPattern: parsedLesson.problemPattern || assignment.slice(0, 140),
          errorSignature: parsedLesson.errorSignature || firstErrorSignature.slice(0, 180) || 'Verified build & test fix',
          fixStrategy: parsedLesson.fixStrategy || lastDiagnosis,
          tags: Array.isArray(parsedLesson.tags) ? parsedLesson.tags.slice(0, 6) : ['repair'],
          verificationSummary: `${lastExec.commandLabel} · exit 0 (${lastExec.durationMs}ms)`,
          createdAt: new Date().toISOString(),
          timesReused: 0,
        };

        emit(
          makeEvent(
            'learn',
            'passed',
            iterationsUsed,
            `Retained lesson: "${learnedSolution.title}"`,
            learnedSolution.fixStrategy,
            { learnedSolution }
          )
        );
      } catch {
        emit(
          makeEvent(
            'learn',
            'info',
            iterationsUsed,
            'Skipped memory distillation',
            'The solution was verified cleanly, though memory extraction was skipped.'
          )
        );
      }
    }

    // 6. DELIVER
    const summaryText = verified
      ? `Verified in ${iterationsUsed} ${iterationsUsed === 1 ? 'cycle' : 'cycles'} with ${allDiffs.length} file ${allDiffs.length === 1 ? 'update' : 'updates'}. ${lastExec.commandLabel} passed cleanly.`
      : `Stopped after ${iterationsUsed} of ${maxIterations} cycles. Remaining failure: ${lastExec.stderr.split('\n')[0] || lastExec.stdout.split('\n')[0] || 'Verification did not pass.'}`;

    emit(
      makeEvent(
        'deliver',
        verified ? 'passed' : 'failed',
        iterationsUsed,
        verified ? 'Verified software ready to deliver' : 'Assignment requires further review',
        summaryText,
        {
          diffs: allDiffs,
          execution: lastExec,
          learnedSolution,
          reusedSolutionIds,
        }
      )
    );

    const completedAt = new Date().toISOString();
    const cpuDelta = process.cpuUsage(startCpu);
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
      receipt: {
        runId,
        mode: 'llm',
        startedAt,
        completedAt,
        durationMs: Date.now() - startWall,
        operationsCount: stepSeq,
        memoryRssMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
        cpuMs: Number(((cpuDelta.user + cpuDelta.system) / 1000).toFixed(1)),
        primitivesAttempted: ['llm-understand', 'llm-diagnose-compose', 'sandbox-verify'],
        primitivesSucceeded: verified ? ['llm-diagnose-compose', 'sandbox-verify'] : [],
        failedApproaches: iterationHistory.filter((h) => h.includes('FAILED')),
        learningLevelReached: reusedSolutionIds.length > 0 ? 3 : verified ? 2 : 1,
        sandboxIsolated: true,
        verified,
      },
    };
  } finally {
    await sandbox.cleanup();
  }
}
