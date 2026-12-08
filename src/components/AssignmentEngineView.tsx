import React, { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Activity,
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Cpu,
  Download,
  FileCode2,
  FolderSync,
  GitCompare,
  Layers,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Undo2,
  Upload,
  Wrench,
} from 'lucide-react';
import type {
  AcceptanceSuiteReport,
  EngineRuntimeMode,
  LearnedSolution,
  MeshPiece,
  SolverCapability,
  SolverDependencyInfo,
  SolverExecutionResult,
  SolverFile,
  SolverFileDiff,
  SolverRunSummary,
  SolverRunnerKind,
  SolverStepEvent,
} from '../types/automind';
import { ASSIGNMENT_PRESETS } from '../utils/assignmentPresets';

interface AssignmentEngineViewProps {
  appName: string;
  pieces: MeshPiece[];
  learnedSolutions: LearnedSolution[];
  runtimeMode: EngineRuntimeMode;
  defaultVerifyMode: SolverRunnerKind;
  defaultMaxCycles: number;
  isImporting: boolean;
  canUndoSolverApply: boolean;
  onChangeRuntimeMode: (mode: EngineRuntimeMode) => void;
  onSaveLearnedSolution: (solution: LearnedSolution) => Promise<void>;
  onRecordLearnedReuse: (ids: string[]) => Promise<void>;
  onDeleteLearnedSolution: (id: string) => Promise<void>;
  onApplyVerifiedFilesToWorkspace: (files: SolverFile[], summary: string) => void;
  onUndoSolverApply: () => void;
  onUploadLocalFiles: (files: FileList, stayOnCurrentPage?: boolean) => Promise<void>;
  onGoToAssembler: () => void;
  onGoToTestRunner: () => void;
}

const CAPABILITY_STEPS: Array<{ id: SolverCapability; label: string; hint: string }> = [
  { id: 'read', label: 'Read', hint: 'Inspect files' },
  { id: 'understand', label: 'Understand', hint: 'Map structure' },
  { id: 'diagnose', label: 'Diagnose', hint: 'Locate cause' },
  { id: 'compose', label: 'Compose', hint: 'Edit code' },
  { id: 'execute', label: 'Execute', hint: 'Run commands' },
  { id: 'verify', label: 'Verify', hint: 'Compile & test' },
  { id: 'correct', label: 'Correct', hint: 'Adjust on fail' },
  { id: 'learn', label: 'Learn', hint: 'Retain fix' },
  { id: 'deliver', label: 'Deliver', hint: 'Verified output' },
];

const LEARNING_LEVEL_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'L1 · Recall',
  2: 'L2 · Recognition',
  3: 'L3 · Generalization',
  4: 'L4 · Composition',
  5: 'L5 · Self-extension',
};

type WorkbenchTab = 'trace' | 'files' | 'dependencies' | 'memory' | 'proof';

function piecesToSolverFiles(pieces: MeshPiece[]): SolverFile[] {
  const seen = new Set<string>();
  const out: SolverFile[] = [];
  for (const p of pieces) {
    if (!p.included && p.role === 'metadata') continue;
    let relPath = (p.normalizedPath || p.name || 'file.txt')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (!relPath || relPath.includes('..')) {
      relPath = p.name.replace(/[^a-zA-Z0-9._-]/g, '_') || `piece_${out.length}.txt`;
    }
    if (seen.has(relPath)) {
      relPath = `${out.length}_${relPath}`;
    }
    seen.add(relPath);
    out.push({
      path: relPath,
      content: p.content || '',
      pieceId: p.id,
    });
  }
  return out;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export const AssignmentEngineView: React.FC<AssignmentEngineViewProps> = ({
  appName,
  pieces,
  learnedSolutions,
  runtimeMode,
  defaultVerifyMode,
  defaultMaxCycles,
  isImporting,
  canUndoSolverApply,
  onChangeRuntimeMode,
  onSaveLearnedSolution,
  onRecordLearnedReuse,
  onDeleteLearnedSolution,
  onApplyVerifiedFilesToWorkspace,
  onUndoSolverApply,
  onUploadLocalFiles,
  onGoToAssembler,
  onGoToTestRunner,
}) => {
  const [assignment, setAssignment] = useState<string>(ASSIGNMENT_PRESETS[0].assignment);
  const [files, setFiles] = useState<SolverFile[]>(() =>
    pieces.length > 0 ? piecesToSolverFiles(pieces) : ASSIGNMENT_PRESETS[0].files
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    pieces.length > 0 ? 'workspace' : ASSIGNMENT_PRESETS[0].id
  );
  const [verifyMode, setVerifyMode] = useState<SolverRunnerKind>(defaultVerifyMode);
  const [maxIterations, setMaxIterations] = useState<number>(defaultMaxCycles);

  // Workbench UI state
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('trace');
  const [selectedFilePath, setSelectedFilePath] = useState<string>(
    () => (pieces.length > 0 ? piecesToSolverFiles(pieces)[0]?.path : ASSIGNMENT_PRESETS[0].files[0]?.path) || ''
  );
  const [showDiffMode, setShowDiffMode] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [memorySearch, setMemorySearch] = useState('');

  // Live execution & solver state
  const [isRunning, setIsRunning] = useState(false);
  const [isCheckingOnly, setIsCheckingOnly] = useState(false);
  const [events, setEvents] = useState<SolverStepEvent[]>([]);
  const [dependencies, setDependencies] = useState<SolverDependencyInfo[]>([]);
  const [runSummary, setRunSummary] = useState<SolverRunSummary | null>(null);
  const [lastManualExec, setLastManualExec] = useState<SolverExecutionResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [appliedToWorkspace, setAppliedToWorkspace] = useState(false);

  // 8-Test Acceptance Proof Suite state
  const [isRunningProof, setIsRunningProof] = useState(false);
  const [proofReport, setProofReport] = useState<AcceptanceSuiteReport | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const traceEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVerifyMode(defaultVerifyMode);
  }, [defaultVerifyMode]);

  useEffect(() => {
    setMaxIterations(defaultMaxCycles);
  }, [defaultMaxCycles]);

  // Keep selectedFilePath valid
  useEffect(() => {
    if (files.length === 0) {
      setSelectedFilePath('');
      return;
    }
    if (!files.some((f) => f.path === selectedFilePath)) {
      setSelectedFilePath(files[0].path);
    }
  }, [files, selectedFilePath]);

  // Scroll live trace smoothly during an active run
  useEffect(() => {
    if (isRunning && activeTab === 'trace') {
      traceEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [events.length, isRunning, activeTab]);

  // Compute live capability status map from real emitted events
  const capabilityStatusMap = useMemo(() => {
    const map: Record<SolverCapability, 'idle' | 'running' | 'passed' | 'failed'> = {
      read: 'idle',
      understand: 'idle',
      diagnose: 'idle',
      compose: 'idle',
      execute: 'idle',
      verify: 'idle',
      correct: 'idle',
      learn: 'idle',
      deliver: 'idle',
    };
    for (const ev of events) {
      map[ev.capability] = ev.status === 'info' ? 'passed' : ev.status;
    }
    return map;
  }, [events]);

  const diffByPath = useMemo(() => {
    const map = new Map<string, SolverFileDiff>();
    if (runSummary?.allDiffs) {
      for (const d of runSummary.allDiffs) {
        map.set(d.path, d);
      }
    } else {
      for (const ev of events) {
        if (ev.diffs) {
          for (const d of ev.diffs) {
            map.set(d.path, d);
          }
        }
      }
    }
    return map;
  }, [runSummary, events]);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedFilePath) ?? null,
    [files, selectedFilePath]
  );

  const filteredMemory = useMemo(() => {
    const q = memorySearch.trim().toLowerCase();
    if (!q) return learnedSolutions;
    return learnedSolutions.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.problemPattern.toLowerCase().includes(q) ||
        m.errorSignature.toLowerCase().includes(q) ||
        m.fixStrategy.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [learnedSolutions, memorySearch]);

  const handleLoadPreset = (presetId: string) => {
    if (presetId === 'workspace') {
      const wsFiles = piecesToSolverFiles(pieces);
      if (wsFiles.length === 0) {
        setErrorMessage('Your active AutoMind workspace has no files loaded yet. Upload a ZIP or pick a sample assignment.');
        return;
      }
      setFiles(wsFiles);
      setSelectedPresetId('workspace');
      setAssignment(
        `Inspect ${appName}, diagnose any TypeScript, JavaScript, or test failures, repair the code, and verify that all checks pass.`
      );
      setSelectedFilePath(wsFiles[0]?.path || '');
      setEvents([]);
      setRunSummary(null);
      setLastManualExec(null);
      setErrorMessage(null);
      setAppliedToWorkspace(false);
      return;
    }

    const found = ASSIGNMENT_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedPresetId(found.id);
    setAssignment(found.assignment);
    setFiles(found.files.map((f) => ({ ...f })));
    setSelectedFilePath(found.files[0]?.path || '');
    setEvents([]);
    setRunSummary(null);
    setLastManualExec(null);
    setDependencies([]);
    setErrorMessage(null);
    setAppliedToWorkspace(false);
  };

  const handleUploadFilesHere = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setErrorMessage(null);

    // Load into workspace AND directly into solver files
    const directLoaded: SolverFile[] = [];
    const arr = Array.from(fileList);
    for (const file of arr) {
      if (file.name.toLowerCase().endsWith('.zip')) {
        await onUploadLocalFiles(fileList, true);
        e.target.value = '';
        setSelectedPresetId('workspace');
        return;
      }
      const text = await file.text();
      directLoaded.push({ path: file.name, content: text });
    }

    await onUploadLocalFiles(fileList, true);
    if (directLoaded.length > 0) {
      setFiles((prev) => {
        const merged = new Map(prev.map((f) => [f.path, f]));
        for (const f of directLoaded) merged.set(f.path, f);
        return Array.from(merged.values());
      });
      setSelectedFilePath(directLoaded[0].path);
    }
    e.target.value = '';
  };

  // Sync newly extracted ZIP files from workspace if user chose workspace mode
  const handleSyncWorkspaceNow = () => {
    const wsFiles = piecesToSolverFiles(pieces);
    if (wsFiles.length === 0) {
      setErrorMessage('No files are currently loaded in the main workspace.');
      return;
    }
    setFiles(wsFiles);
    setSelectedPresetId('workspace');
    setSelectedFilePath(wsFiles[0]?.path || '');
    setErrorMessage(null);
  };

  const handleAddFile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFileName.trim().replace(/^\/+/, '');
    if (!cleaned || cleaned.includes('..')) return;
    if (files.some((f) => f.path === cleaned)) {
      setSelectedFilePath(cleaned);
      setNewFileName('');
      return;
    }
    const starter = cleaned.endsWith('.test.ts') || cleaned.endsWith('.test.mjs')
      ? `import test from 'node:test';\nimport assert from 'node:assert/strict';\n\ntest('sample check', () => {\n  assert.equal(1 + 1, 2);\n});\n`
      : `// ${cleaned}\nexport {};\n`;
    setFiles((prev) => [...prev, { path: cleaned, content: starter }]);
    setSelectedFilePath(cleaned);
    setNewFileName('');
  };

  const handleUpdateFileContent = (path: string, content: string) => {
    setFiles((prev) => prev.map((f) => (f.path === path ? { ...f, content } : f)));
  };

  const handleRemoveFile = (path: string) => {
    setFiles((prev) => prev.filter((f) => f.path !== path));
  };

  const handleManualExecute = async (mode: SolverRunnerKind) => {
    if (files.length === 0 || isRunning || isCheckingOnly) return;
    setIsCheckingOnly(true);
    setErrorMessage(null);
    setActiveTab('trace');

    try {
      const response = await fetch('/api/solver/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files,
          mode,
          targetFile: mode === 'run' ? selectedFilePath : undefined,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        dependencies?: SolverDependencyInfo[];
        execution?: SolverExecutionResult;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || `Execution failed (HTTP ${response.status}).`);
      }
      if (Array.isArray(data.dependencies)) {
        setDependencies(data.dependencies);
      }
      if (data.execution) {
        setLastManualExec(data.execution);
        const exec = data.execution;
        setEvents((prev) => [
          ...prev,
          {
            id: `manual_${Date.now()}`,
            capability: mode === 'compile' || mode === 'test' ? 'verify' : 'execute',
            status: exec.ok ? 'passed' : 'failed',
            iteration: 0,
            title: `${exec.commandLabel} — ${exec.ok ? 'Passed' : `Failed (exit ${exec.exitCode})`}`,
            detail:
              typeof exec.testsTotal === 'number'
                ? `${exec.testsPassed ?? 0}/${exec.testsTotal} tests passed in ${exec.durationMs}ms.`
                : `Finished in ${exec.durationMs}ms.`,
            timestamp: new Date().toISOString(),
            execution: exec,
          },
        ]);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to execute files.');
    } finally {
      setIsCheckingOnly(false);
    }
  };

  const handleStopRun = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsRunning(false);
  };

  const handleRunAutonomousLoop = async () => {
    if (isRunning || !assignment.trim() || files.length === 0) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsRunning(true);
    setErrorMessage(null);
    setEvents([]);
    setRunSummary(null);
    setLastManualExec(null);
    setAppliedToWorkspace(false);
    setActiveTab('trace');

    try {
      const response = await fetch('/api/solver/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignment,
          files,
          verifyMode,
          targetFile: verifyMode === 'run' ? selectedFilePath : undefined,
          maxIterations,
          learnedSolutions,
          runtimeMode,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          errPayload.error || `Assignment engine failed (HTTP ${response.status}).`
        );
      }

      if (!response.body) {
        throw new Error('Server did not return a live event stream.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          newlineIdx = buffer.indexOf('\n');

          if (!line) continue;
          let parsed: {
            type?: 'step' | 'complete' | 'error';
            event?: SolverStepEvent;
            summary?: SolverRunSummary;
            error?: string;
          };
          try {
            parsed = JSON.parse(line);
          } catch {
            continue;
          }

          if (parsed.type === 'step' && parsed.event) {
            const ev = parsed.event;
            setEvents((prev) => [...prev, ev]);
            if (ev.dependencies && ev.dependencies.length > 0) {
              setDependencies(ev.dependencies);
            }
          } else if (parsed.type === 'complete' && parsed.summary) {
            const summary = parsed.summary;
            setRunSummary(summary);
            setFiles(summary.finalFiles);
            if (summary.reusedSolutionIds && summary.reusedSolutionIds.length > 0) {
              void onRecordLearnedReuse(summary.reusedSolutionIds);
            }
            if (summary.learnedSolution) {
              void onSaveLearnedSolution(summary.learnedSolution);
            }
          } else if (parsed.type === 'error' && parsed.error) {
            setErrorMessage(parsed.error);
          }
        }
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setErrorMessage('Stopped active assignment run.');
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to complete assignment verification.'
        );
      }
    } finally {
      abortControllerRef.current = null;
      setIsRunning(false);
    }
  };

  const handleRunAcceptanceSuite = async () => {
    if (isRunningProof || isRunning) return;
    setIsRunningProof(true);
    setErrorMessage(null);
    setActiveTab('proof');
    try {
      const response = await fetch('/api/solver/acceptance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await response.json().catch(() => ({}))) as AcceptanceSuiteReport & {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || `Proof suite failed (HTTP ${response.status}).`);
      }
      setProofReport(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to run acceptance proof suite.'
      );
    } finally {
      setIsRunningProof(false);
    }
  };

  const handleRunAcceptanceSuite = async () => {
    if (isRunningProof || isRunning) return;
    setIsRunningProof(true);
    setErrorMessage(null);
    setActiveTab('proof');
    try {
      const response = await fetch('/api/solver/acceptance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await response.json().catch(() => ({}))) as AcceptanceSuiteReport & {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || `Proof suite failed (HTTP ${response.status}).`);
      }
      setProofReport(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to run acceptance proof suite.'
      );
    } finally {
      setIsRunningProof(false);
    }
  };

  const handleDownloadVerifiedZip = async () => {
    const zip = new JSZip();
    for (const f of files) {
      zip.file(f.path, f.content);
    }
    if (runSummary) {
      zip.file(
        'VERIFICATION_REPORT.md',
        [
          `# Verified Assignment Delivery`,
          `Status: ${runSummary.verified ? 'VERIFIED' : 'INCOMPLETE'}`,
          `Cycles Used: ${runSummary.iterationsUsed}/${runSummary.maxIterations}`,
          `Completed: ${runSummary.completedAt}`,
          '',
          `## Summary`,
          runSummary.summary,
          '',
          `## Modified Files`,
          ...runSummary.allDiffs.map(
            (d) => `- ${d.action}: ${d.path} (+${d.linesAdded} / -${d.linesRemoved})`
          ),
        ].join('\n')
      );
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'automind'}-verified.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".zip,.ts,.tsx,.js,.jsx,.mjs,.cjs,.json,.html,.css,.md,.txt"
        onChange={handleUploadFilesHere}
        className="hidden"
      />

      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Assignment Engine
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Inspect source code, diagnose real compiler and test failures, compose repairs, and verify in a closed loop until all checks pass.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isImporting || isRunning}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="h-4 w-4 text-blue-700" />
            Upload Files / ZIP
          </button>

          {isRunning ? (
            <button
              type="button"
              onClick={handleStopRun}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 whitespace-nowrap"
            >
              <Square className="h-4 w-4" />
              Stop Run
            </button>
          ) : (
            <button
              type="button"
              disabled={!assignment.trim() || files.length === 0 || isCheckingOnly}
              onClick={handleRunAutonomousLoop}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="h-4 w-4" />
              Run & Verify
            </button>
          )}
        </div>
      </div>

      {/* 9-Capability Live Pipeline Strip */}
      <section
        aria-label="Engineering capability pipeline"
        className="rounded-lg border border-slate-200 bg-white p-3 sm:p-4"
      >
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-9">
          {CAPABILITY_STEPS.map((cap, idx) => {
            const st = capabilityStatusMap[cap.id];
            const stateColor =
              st === 'passed'
                ? 'border-teal-200 bg-teal-50/70 text-teal-900'
                : st === 'failed'
                ? 'border-red-200 bg-red-50/70 text-red-900'
                : st === 'running'
                ? 'border-blue-300 bg-blue-50 text-blue-900'
                : 'border-slate-200 bg-slate-50/60 text-slate-600';
            const stateLabel =
              st === 'passed'
                ? 'Done'
                : st === 'failed'
                ? 'Failed'
                : st === 'running'
                ? 'Active'
                : cap.hint;

            return (
              <div
                key={cap.id}
                className={`rounded-md border px-2.5 py-2 transition-colors ${stateColor}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] tabular-nums opacity-70">
                    0{idx + 1}
                  </span>
                  {st === 'running' && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />}
                  {st === 'passed' && <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" />}
                  {st === 'failed' && <AlertCircle className="h-3.5 w-3.5 text-red-600" />}
                </div>
                <div className="mt-1 text-xs font-semibold leading-tight">{cap.label}</div>
                <div className="mt-0.5 truncate text-[11px] opacity-80">{stateLabel}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Assignment Configuration & Source Controls */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="assignment-source" className="text-xs font-semibold text-slate-700">
              Project Source
            </label>
            <select
              id="assignment-source"
              disabled={isRunning}
              value={selectedPresetId}
              onChange={(e) => handleLoadPreset(e.target.value)}
              className="min-h-[40px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-base sm:text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
            >
              <option value="workspace">
                Current AutoMind Workspace ({pieces.length} files)
              </option>
              {ASSIGNMENT_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  Sample: {preset.name} ({preset.language})
                </option>
              ))}
            </select>

            {pieces.length > 0 && (
              <button
                type="button"
                disabled={isRunning}
                onClick={handleSyncWorkspaceNow}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <FolderSync className="h-3.5 w-3.5" />
                Sync Workspace ({pieces.length})
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600">
            <div
              role="group"
              aria-label="Execution runtime mode"
              className="inline-flex rounded-md border border-slate-300 bg-slate-100 p-0.5"
            >
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onChangeRuntimeMode('headless')}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  runtimeMode === 'headless'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Cpu className="h-3.5 w-3.5 text-teal-700" />
                Headless (No LLM)
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onChangeRuntimeMode('llm')}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  runtimeMode === 'llm'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                With LLM
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5">
              <span>Verification</span>
              <select
                disabled={isRunning}
                value={verifyMode}
                onChange={(e) => setVerifyMode(e.target.value as SolverRunnerKind)}
                className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
              >
                <option value="auto">Compile + Tests (Auto)</option>
                <option value="compile">Compile / Syntax Only</option>
                <option value="test">Run Tests Only</option>
                <option value="run">Execute Active Script</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span>Max Cycles</span>
              <select
                disabled={isRunning}
                value={maxIterations}
                onChange={(e) => setMaxIterations(Number(e.target.value))}
                className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-800"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div>
          <label htmlFor="assignment-brief" className="block text-xs font-semibold text-slate-700 mb-1">
            Coding Assignment & Verification Goal
          </label>
          <textarea
            id="assignment-brief"
            rows={3}
            disabled={isRunning}
            value={assignment}
            onChange={(e) => setAssignment(e.target.value)}
            placeholder="Describe the bugs to diagnose, features to implement, or failing tests to repair..."
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {files.length} {files.length === 1 ? 'file' : 'files'} loaded · {learnedSolutions.length} learned{' '}
            {learnedSolutions.length === 1 ? 'pattern' : 'patterns'} in memory
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRunning || isCheckingOnly || files.length === 0}
              onClick={() => handleManualExecute('compile')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {isCheckingOnly ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wrench className="h-3.5 w-3.5" />
              )}
              Compile Check
            </button>
            <button
              type="button"
              disabled={isRunning || isCheckingOnly || files.length === 0}
              onClick={() => handleManualExecute('test')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Terminal className="h-3.5 w-3.5" />
              Run Tests
            </button>
            <button
              type="button"
              disabled={isRunning || isCheckingOnly || files.length === 0}
              onClick={() => handleManualExecute('run')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              Run Script
            </button>
          </div>
        </div>
      </section>

      {/* Real Error Banner */}
      {errorMessage && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Deliver Banner (shown upon run completion) */}
      {runSummary && (
        <section
          className={`rounded-lg border p-4 space-y-3 ${
            runSummary.verified
              ? 'border-teal-200 bg-teal-50/70 text-teal-950'
              : 'border-amber-200 bg-amber-50/70 text-amber-950'
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold">
                {runSummary.verified ? (
                  <CheckCircle2 className="h-4 w-4 text-teal-700" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-amber-700" />
                )}
                <span>
                  {runSummary.verified
                    ? 'Verified Repair Ready to Deliver'
                    : 'Run Finished — Verification Incomplete'}
                </span>
              </div>
              <p className="text-xs opacity-90">{runSummary.summary}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onApplyVerifiedFilesToWorkspace(runSummary.finalFiles, runSummary.summary);
                  setAppliedToWorkspace(true);
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Check className="h-3.5 w-3.5" />
                {appliedToWorkspace ? 'Applied to Workspace' : 'Apply to Workspace'}
              </button>

              {canUndoSolverApply && (
                <button
                  type="button"
                  onClick={onUndoSolverApply}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo Apply
                </button>
              )}

              <button
                type="button"
                onClick={handleDownloadVerifiedZip}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Download Verified ZIP
              </button>

              <button
                type="button"
                onClick={onGoToAssembler}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Layers className="h-3.5 w-3.5" />
                Assembler
              </button>
              <button
                type="button"
                onClick={onGoToTestRunner}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Play className="h-3.5 w-3.5" />
                Test Runner
              </button>
            </div>
          </div>

          {runSummary.receipt && (
            <div className="border-t border-black/10 pt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
                <span className="font-sans font-semibold text-slate-900">Execution Receipt</span>
                <span>
                  Mode: {runSummary.receipt.mode === 'headless' ? 'Headless (Zero LLM)' : 'With LLM'}
                </span>
                <span>Duration: {runSummary.receipt.durationMs}ms</span>
                <span>CPU: {runSummary.receipt.cpuMs}ms</span>
                <span>RSS: {runSummary.receipt.memoryRssMb} MB</span>
                <span>Ops: {runSummary.receipt.operationsCount}</span>
                <span>{LEARNING_LEVEL_LABELS[runSummary.receipt.learningLevelReached]}</span>
                <span>
                  Sandbox: {runSummary.receipt.sandboxIsolated ? 'Isolated' : 'Direct'}
                </span>
              </div>
              {runSummary.receipt.failedApproaches.length > 0 && (
                <div className="text-xs opacity-90">
                  <span className="font-semibold">Adapted away from:</span>{' '}
                  {runSummary.receipt.failedApproaches.join(' · ')}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Segmented Workbench Tabs */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-3 py-2 sm:px-4">
          <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-200/70 p-0.5">
            {(
              [
                { id: 'trace', label: 'Execution Trace', count: events.length },
                { id: 'files', label: 'Files & Diffs', count: files.length },
                { id: 'dependencies', label: 'Dependencies', count: dependencies.length },
                { id: 'memory', label: 'Learned Memory', count: learnedSolutions.length },
                {
                  id: 'proof',
                  label: 'Proof Suite',
                  count: proofReport ? proofReport.passedCount : 8,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    {tab.id === 'proof' && proofReport
                      ? `${proofReport.passedCount}/${proofReport.totalCount}`
                      : tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {lastManualExec && activeTab === 'trace' && (
            <span className="font-mono text-xs tabular-nums text-slate-500">
              Last check: exit {lastManualExec.exitCode} · {lastManualExec.durationMs}ms
            </span>
          )}
        </div>

        {/* TAB 1: EXECUTION TRACE */}
        {activeTab === 'trace' && (
          <div className="p-4 space-y-3 min-h-[380px]">
            {events.length === 0 ? (
              <div className="mx-auto max-w-lg py-10 text-center space-y-3">
                <Terminal className="mx-auto h-8 w-8 text-slate-300" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Ready to inspect, execute, and verify
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Click <strong>Run &amp; Verify</strong> to start the closed-loop solver on your loaded files, or click <strong>Compile Check</strong> / <strong>Run Tests</strong> to inspect real baseline results first.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {events.map((ev) => {
                  const capLabel =
                    CAPABILITY_STEPS.find((c) => c.id === ev.capability)?.label ?? ev.capability;
                  const statusText =
                    ev.status === 'passed'
                      ? 'Passed'
                      : ev.status === 'failed'
                      ? 'Failed'
                      : ev.status === 'running'
                      ? 'Running'
                      : 'Info';
                  const statusColor =
                    ev.status === 'passed'
                      ? 'text-teal-700'
                      : ev.status === 'failed'
                      ? 'text-red-700'
                      : ev.status === 'running'
                      ? 'text-blue-700'
                      : 'text-slate-600';

                  return (
                    <div key={ev.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-semibold text-slate-900">{capLabel}</span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                          {ev.iteration > 0 && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span className="font-mono tabular-nums text-slate-500">
                                Cycle {ev.iteration}
                              </span>
                            </>
                          )}
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-slate-400">
                          {formatTime(ev.timestamp)}
                        </span>
                      </div>

                      <div className="text-sm font-medium text-slate-900">{ev.title}</div>
                      {ev.detail && (
                        <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                          {ev.detail}
                        </p>
                      )}

                      {ev.reusedSolutionIds && ev.reusedSolutionIds.length > 0 && (
                        <div className="text-xs font-medium text-blue-800">
                          Reused {ev.reusedSolutionIds.length} retained solution
                          {ev.reusedSolutionIds.length === 1 ? '' : 's'} from Learned Memory.
                        </div>
                      )}

                      {ev.execution && (
                        <div className="rounded-md border border-slate-200 bg-slate-950 text-slate-100 overflow-hidden">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-1.5 text-[11px] font-mono text-slate-300">
                            <span className="truncate">{ev.execution.commandLabel}</span>
                            <span className="tabular-nums shrink-0">
                              exit {ev.execution.exitCode} · {ev.execution.durationMs}ms
                              {typeof ev.execution.testsTotal === 'number'
                                ? ` · ${ev.execution.testsPassed ?? 0}/${ev.execution.testsTotal} passed`
                                : ''}
                            </span>
                          </div>
                          {(ev.execution.stdout || ev.execution.stderr) && (
                            <pre className="max-h-56 overflow-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
                              {[ev.execution.stdout, ev.execution.stderr]
                                .filter(Boolean)
                                .join('\n')}
                            </pre>
                          )}
                        </div>
                      )}

                      {ev.diffs && ev.diffs.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-700">
                          {ev.diffs.map((d) => (
                            <button
                              key={d.path}
                              type="button"
                              onClick={() => {
                                setSelectedFilePath(d.path);
                                setShowDiffMode(true);
                                setActiveTab('files');
                              }}
                              className="inline-flex items-center gap-1.5 text-blue-700 hover:underline"
                            >
                              <GitCompare className="h-3.5 w-3.5" />
                              <span>{d.path}</span>
                              <span className="text-teal-700">+{d.linesAdded}</span>
                              <span className="text-red-600">-{d.linesRemoved}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={traceEndRef} />
              </div>
            )}
          </div>
        )}

        {/* TAB 2: FILES & DIFFS */}
        {activeTab === 'files' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[420px]">
            <div className="border-b lg:border-b-0 lg:border-r border-slate-200 lg:col-span-4 p-3 space-y-3">
              <form onSubmit={handleAddFile} className="flex gap-1.5">
                <input
                  type="text"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  placeholder="Add file (e.g. helper.ts)"
                  className="flex-1 min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newFileName.trim()}
                  aria-label="Add file"
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </form>

              <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto">
                {files.map((f) => {
                  const diff = diffByPath.get(f.path);
                  const active = f.path === selectedFilePath;
                  return (
                    <div
                      key={f.path}
                      className={`flex items-center justify-between gap-2 px-2 py-2 rounded transition-colors ${
                        active ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedFilePath(f.path)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-mono"
                      >
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        <span className="truncate">{f.path}</span>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {diff && (
                          <span className="font-mono text-[11px] tabular-nums">
                            <span className="text-teal-700">+{diff.linesAdded}</span>/
                            <span className="text-red-600">-{diff.linesRemoved}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => handleRemoveFile(f.path)}
                          aria-label={`Remove ${f.path}`}
                          className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-8 flex flex-col">
              {activeFile ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 text-xs">
                    <span className="font-mono font-semibold text-slate-800 truncate">
                      {activeFile.path}
                    </span>
                    <div className="flex items-center gap-2">
                      {diffByPath.has(activeFile.path) && (
                        <button
                          type="button"
                          onClick={() => setShowDiffMode((v) => !v)}
                          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                            showDiffMode
                              ? 'border-blue-300 bg-blue-50 text-blue-800'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          <GitCompare className="h-3.5 w-3.5" />
                          {showDiffMode ? 'Edit Source' : 'Compare Diff'}
                        </button>
                      )}
                      {diffByPath.has(activeFile.path) && (
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => {
                            const d = diffByPath.get(activeFile.path);
                            if (d) handleUpdateFileContent(activeFile.path, d.before);
                          }}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Revert File
                        </button>
                      )}
                    </div>
                  </div>

                  {showDiffMode && diffByPath.has(activeFile.path) ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 flex-1">
                      <div className="flex flex-col">
                        <div className="bg-red-50/60 px-3 py-1.5 text-[11px] font-semibold text-red-800 border-b border-slate-200">
                          Before
                        </div>
                        <pre className="flex-1 overflow-auto p-3 font-mono text-xs text-slate-700 whitespace-pre">
                          {diffByPath.get(activeFile.path)?.before || '(new file)'}
                        </pre>
                      </div>
                      <div className="flex flex-col">
                        <div className="bg-teal-50/60 px-3 py-1.5 text-[11px] font-semibold text-teal-800 border-b border-slate-200">
                          After (Composed &amp; Verified)
                        </div>
                        <pre className="flex-1 overflow-auto p-3 font-mono text-xs text-slate-900 whitespace-pre">
                          {diffByPath.get(activeFile.path)?.after || '(deleted)'}
                        </pre>
                      </div>
                    </div>
                  ) : (
                    <textarea
                      value={activeFile.content}
                      disabled={isRunning}
                      onChange={(e) => handleUpdateFileContent(activeFile.path, e.target.value)}
                      spellCheck={false}
                      className="flex-1 min-h-[360px] w-full resize-none bg-white p-4 font-mono text-xs leading-relaxed text-slate-900 focus:outline-none"
                    />
                  )}
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
                  Select a file to inspect or edit its source code.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: DEPENDENCIES */}
        {activeTab === 'dependencies' && (
          <div className="p-4 min-h-[360px]">
            {dependencies.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Code2 className="mx-auto h-7 w-7 text-slate-300" />
                <p className="text-sm font-medium text-slate-800">No dependency scan yet</p>
                <p className="text-xs text-slate-500">
                  Run <strong>Compile Check</strong>, <strong>Run Tests</strong>, or{' '}
                  <strong>Run &amp; Verify</strong> to map imports, exports, and test files.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 font-semibold">File</th>
                      <th className="py-2 pr-4 font-semibold">Type</th>
                      <th className="py-2 pr-4 font-semibold text-right">Lines</th>
                      <th className="py-2 pr-4 font-semibold">Imports</th>
                      <th className="py-2 font-semibold">Exports</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dependencies.map((dep) => (
                      <tr key={dep.path} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-4 font-mono font-medium text-slate-900">
                          {dep.path}
                          {dep.isTest && (
                            <span className="ml-2 text-blue-700 font-sans font-semibold">
                              Test
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-600">{dep.language}</td>
                        <td className="py-2.5 pr-4 font-mono tabular-nums text-right text-slate-600">
                          {dep.lines}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-slate-600">
                          {dep.imports.length > 0 ? dep.imports.join(', ') : '—'}
                        </td>
                        <td className="py-2.5 font-mono text-slate-600">
                          {dep.exports.length > 0 ? dep.exports.join(', ') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: LEARNED MEMORY */}
        {activeTab === 'memory' && (
          <div className="p-4 space-y-4 min-h-[360px]">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-600">
                Verified repair patterns retained across sessions and automatically matched during Understand &amp; Diagnose.
              </p>
              <div className="relative sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={memorySearch}
                  onChange={(e) => setMemorySearch(e.target.value)}
                  placeholder="Filter learned solutions..."
                  className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-base sm:text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {filteredMemory.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <BookOpen className="mx-auto h-7 w-7 text-slate-300" />
                <p className="text-sm font-medium text-slate-800">
                  {learnedSolutions.length === 0
                    ? 'No learned solutions retained yet'
                    : 'No matching learned patterns'}
                </p>
                <p className="text-xs text-slate-500">
                  When an assignment passes verification, the engine automatically distills and saves the fix pattern here for reuse.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border-t border-slate-200">
                {filteredMemory.map((mem) => (
                  <div key={mem.id} className="py-3.5 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-slate-900">
                        <span>{mem.title}</span>
                        {mem.learningLevel && (
                          <span className="font-mono text-xs font-semibold text-blue-700">
                            · {LEARNING_LEVEL_LABELS[mem.learningLevel]}
                          </span>
                        )}
                        <span className="font-mono text-xs font-normal tabular-nums text-slate-500">
                          · Reused {mem.timesReused} {mem.timesReused === 1 ? 'time' : 'times'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        <span className="font-semibold text-slate-800">Strategy:</span>{' '}
                        {mem.fixStrategy}
                      </p>
                      <p className="text-xs text-slate-500">
                        <span className="font-medium text-slate-600">Pattern:</span>{' '}
                        {mem.problemPattern}
                      </p>
                      {mem.failedApproaches && mem.failedApproaches.length > 0 && (
                        <p className="text-xs text-amber-800">
                          <span className="font-medium">Avoided approaches:</span>{' '}
                          {mem.failedApproaches.join(' · ')}
                        </p>
                      )}
                      <div className="text-[11px] font-mono text-slate-500">
                        {mem.tags.join(' · ')} · {mem.verificationSummary}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onDeleteLearnedSolution(mem.id)}
                      aria-label={`Delete ${mem.title}`}
                      className="inline-flex min-h-[38px] items-center gap-1 self-start rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-700 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: 8-TEST ACCEPTANCE PROOF SUITE */}
        {activeTab === 'proof' && (
          <div className="p-4 space-y-4 min-h-[380px]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-4">
              <div className="space-y-1 max-w-2xl">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-teal-700" />
                  <span>8-Test Self-Cultivating Acceptance Proof Suite</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Independently proves native zero-LLM coding, learning &amp; reuse, generalization to unfamiliar code, primitive composition, isolated self-build, checkpoint recovery, measured CPU/memory efficiency, and sandbox security isolation.
                </p>
              </div>

              <button
                type="button"
                disabled={isRunningProof || isRunning}
                onClick={handleRunAcceptanceSuite}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isRunningProof ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Activity className="h-4 w-4" />
                )}
                {isRunningProof ? 'Running 8 Proofs...' : 'Run 8-Test Proof Suite'}
              </button>
            </div>

            {!proofReport ? (
              <div className="mx-auto max-w-lg py-10 text-center space-y-3">
                <ShieldCheck className="mx-auto h-8 w-8 text-slate-300" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Execute verifiable zero-LLM acceptance benchmarks
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Click <strong>Run 8-Test Proof Suite</strong> to run real isolated Node/TypeScript sandboxes with all LLMs disabled and inspect live evidence for every acceptance requirement.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3.5 py-2.5 text-xs ${
                    proofReport.allPassed
                      ? 'border-teal-200 bg-teal-50/70 text-teal-900'
                      : 'border-amber-200 bg-amber-50/70 text-amber-900'
                  }`}
                >
                  <span className="font-semibold">
                    {proofReport.allPassed
                      ? `All ${proofReport.passedCount}/${proofReport.totalCount} acceptance proofs verified with zero LLM calls`
                      : `${proofReport.passedCount}/${proofReport.totalCount} acceptance proofs passed`}
                  </span>
                  <span className="font-mono tabular-nums opacity-85">
                    Total {proofReport.totalDurationMs}ms · {formatTime(proofReport.runAt)}
                  </span>
                </div>

                <div className="divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
                  {proofReport.results.map((item, idx) => (
                    <div
                      key={item.id}
                      className="p-3.5 bg-white flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs">
                          <span className="font-mono tabular-nums text-slate-400">
                            0{idx + 1}
                          </span>
                          <span className="font-semibold text-slate-900">{item.name}</span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span
                            className={`font-semibold ${
                              item.passed ? 'text-teal-700' : 'text-red-700'
                            }`}
                          >
                            {item.passed ? 'Verified' : 'Failed'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">{item.requirement}</p>
                        <p className="text-xs font-mono text-slate-800 leading-relaxed break-words">
                          {item.evidence}
                        </p>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-slate-500 shrink-0">
                        {item.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
