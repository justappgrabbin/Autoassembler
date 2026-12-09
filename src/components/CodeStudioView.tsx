import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  FileCode2,
  FilePlus2,
  Loader2,
  Play,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Wrench,
} from 'lucide-react';
import type {
  CodeAuditReport,
  CodeCorrectPreset,
  CodeCorrectionResult,
  CodeDiagnostic,
  EngineRuntimeMode,
  MeshPiece,
  SolverFile,
} from '../types/automind';

interface CodeStudioViewProps {
  appName: string;
  pieces: MeshPiece[];
  runtimeMode: EngineRuntimeMode;
  onChangeRuntimeMode: (mode: EngineRuntimeMode) => void;
  onUpdatePieceContent: (pieceId: string, newContent: string) => void;
  onCreateFile: (filePath: string, content: string) => void;
  onDeletePiece: (pieceId: string) => void;
  onUploadLocalFiles: (files: FileList) => void;
  onApplyCorrectedFiles: (files: SolverFile[], summary: string) => void;
  canUndoWorkspace: boolean;
  canRedoWorkspace: boolean;
  onUndoWorkspace: () => void;
  onRedoWorkspace: () => void;
}

interface FileEditHistory {
  past: string[];
  future: string[];
}

const PRESETS: Array<{ id: CodeCorrectPreset; label: string; desc: string }> = [
  { id: 'fix-errors', label: 'Fix Compile & Test Errors', desc: 'Repair broken code & JSON' },
  { id: 'harden-types', label: 'Harden Types & Guards', desc: 'Eliminate type gaps & null bugs' },
  { id: 'clean-format', label: 'Clean & Format', desc: 'Normalize JSON & whitespace' },
  { id: 'add-tests', label: 'Add Unit Tests', desc: 'Add runnable verification tests' },
  { id: 'custom', label: 'Custom Instruction', desc: 'Apply arbitrary edit directions' },
];

export function CodeStudioView({
  appName,
  pieces,
  runtimeMode,
  onChangeRuntimeMode,
  onUpdatePieceContent,
  onCreateFile,
  onDeletePiece,
  onUploadLocalFiles,
  onApplyCorrectedFiles,
  canUndoWorkspace,
  canRedoWorkspace,
  onUndoWorkspace,
  onRedoWorkspace,
}: CodeStudioViewProps) {
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(pieces[0]?.id || null);
  const [fileFilter, setFileFilter] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [historyByPiece, setHistoryByPiece] = useState<Record<string, FileEditHistory>>({});
  const [showNewFile, setShowNewFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('src/module.ts');

  // Audit & Code Corrector state
  const [auditing, setAuditing] = useState(false);
  const [auditReport, setAuditReport] = useState<CodeAuditReport | null>(null);
  const [preset, setPreset] = useState<CodeCorrectPreset>('fix-errors');
  const [instructions, setInstructions] = useState('');
  const [correcting, setCorrecting] = useState(false);
  const [correctionResult, setCorrectionResult] = useState<CodeCorrectionResult | null>(null);
  const [activeDiffPath, setActiveDiffPath] = useState<string | null>(null);
  const [lastAppliedBeforeFiles, setLastAppliedBeforeFiles] = useState<SolverFile[] | null>(null);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedPiece = useMemo(
    () => pieces.find((p) => p.id === selectedPieceId) || pieces[0] || null,
    [pieces, selectedPieceId]
  );

  useEffect(() => {
    if (selectedPiece && selectedPiece.id !== selectedPieceId) {
      setSelectedPieceId(selectedPiece.id);
    }
  }, [selectedPiece, selectedPieceId]);

  useEffect(() => {
    setDraftContent(selectedPiece?.content ?? '');
  }, [selectedPiece?.id, selectedPiece?.content]);

  const filteredPieces = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    return pieces.filter((p) => {
      const label = (p.normalizedPath || p.name).toLowerCase();
      return !q || label.includes(q);
    });
  }, [pieces, fileFilter]);

  const solverFiles = useMemo<SolverFile[]>(
    () =>
      pieces.map((p) => ({
        path: p.normalizedPath || p.name,
        content: p.id === selectedPiece?.id ? draftContent : p.content,
      })),
    [pieces, selectedPiece?.id, draftContent]
  );

  const isDirty = Boolean(selectedPiece && draftContent !== selectedPiece.content);

  const activeHistory = selectedPiece
    ? historyByPiece[selectedPiece.id] || { past: [], future: [] }
    : { past: [], future: [] };

  const handleEditorChange = (nextValue: string) => {
    if (!selectedPiece) return;
    setHistoryByPiece((prev) => {
      const cur = prev[selectedPiece.id] || { past: [], future: [] };
      const nextPast = [...cur.past, draftContent].slice(-60);
      return {
        ...prev,
        [selectedPiece.id]: { past: nextPast, future: [] },
      };
    });
    setDraftContent(nextValue);
  };

  const handleUndoFileEdit = () => {
    if (!selectedPiece) return;
    const cur = historyByPiece[selectedPiece.id];
    if (!cur || cur.past.length === 0) return;
    const previous = cur.past[cur.past.length - 1];
    setHistoryByPiece((prev) => ({
      ...prev,
      [selectedPiece.id]: {
        past: cur.past.slice(0, -1),
        future: [draftContent, ...cur.future].slice(0, 60),
      },
    }));
    setDraftContent(previous);
  };

  const handleRedoFileEdit = () => {
    if (!selectedPiece) return;
    const cur = historyByPiece[selectedPiece.id];
    if (!cur || cur.future.length === 0) return;
    const nextVal = cur.future[0];
    setHistoryByPiece((prev) => ({
      ...prev,
      [selectedPiece.id]: {
        past: [...cur.past, draftContent].slice(-60),
        future: cur.future.slice(1),
      },
    }));
    setDraftContent(nextVal);
  };

  const handleSaveActiveFile = () => {
    if (!selectedPiece) return;
    onUpdatePieceContent(selectedPiece.id, draftContent);
    setStudioNotice(`Saved ${selectedPiece.normalizedPath || selectedPiece.name}.`);
  };

  const handleRevertActiveFile = () => {
    if (!selectedPiece) return;
    setHistoryByPiece((prev) => {
      const cur = prev[selectedPiece.id] || { past: [], future: [] };
      return {
        ...prev,
        [selectedPiece.id]: {
          past: [...cur.past, draftContent].slice(-60),
          future: [],
        },
      };
    });
    setDraftContent(selectedPiece.content);
    setStudioNotice(`Reverted unsaved changes in ${selectedPiece.normalizedPath || selectedPiece.name}.`);
  };

  const handleCreateNewFile = () => {
    const clean = newFilePath.trim().replace(/^\/+/, '');
    if (!clean) return;
    onCreateFile(clean, clean.endsWith('.json') ? '{\n  \n}\n' : `// ${clean}\nexport {};\n`);
    setShowNewFile(false);
    setNewFilePath('src/module.ts');
    setStudioNotice(`Created ${clean}.`);
  };

  const handleRunAudit = async () => {
    setAuditing(true);
    setStudioError(null);
    setStudioNotice(null);
    try {
      const res = await fetch('/api/code/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: solverFiles }),
      });
      const data = (await res.json()) as CodeAuditReport & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Code audit failed.');
      setAuditReport(data);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Code audit failed.');
    } finally {
      setAuditing(false);
    }
  };

  const handleRunCodeCorrector = async () => {
    if (solverFiles.length === 0) {
      setStudioError('Create or import at least one file before running the Code Corrector.');
      return;
    }
    setCorrecting(true);
    setStudioError(null);
    setStudioNotice(null);
    try {
      const res = await fetch('/api/code/correct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: solverFiles,
          targetFile: selectedPiece ? selectedPiece.normalizedPath || selectedPiece.name : undefined,
          preset,
          instructions: instructions.trim() || undefined,
          runtimeMode,
        }),
      });
      const data = (await res.json()) as CodeCorrectionResult & { error?: string };
      if (!res.ok || !data.finalFiles) {
        throw new Error(data.error || 'Code correction failed.');
      }
      setCorrectionResult(data);
      setAuditReport(data.afterAudit);
      setActiveDiffPath(data.diffs[0]?.path || null);
      setStudioNotice(data.summary);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Code correction failed.');
    } finally {
      setCorrecting(false);
    }
  };

  const handleApplyCorrection = () => {
    if (!correctionResult) return;
    setLastAppliedBeforeFiles(solverFiles.map((f) => ({ ...f })));
    onApplyCorrectedFiles(correctionResult.finalFiles, correctionResult.summary);
    setStudioNotice(`Applied ${correctionResult.diffs.length} corrected file(s) to workspace.`);
    setCorrectionResult(null);
    setActiveDiffPath(null);
  };

  const handleUndoLastCorrection = () => {
    if (!lastAppliedBeforeFiles) return;
    onApplyCorrectedFiles(lastAppliedBeforeFiles, 'Undid last Code Corrector patch.');
    setLastAppliedBeforeFiles(null);
    setStudioNotice('Undid last Code Corrector patch and restored prior files.');
  };

  const handleJumpToDiagnostic = (diag: CodeDiagnostic) => {
    const match = pieces.find(
      (p) => (p.normalizedPath || p.name) === diag.file || p.name === diag.file
    );
    if (match) {
      setSelectedPieceId(match.id);
      setTimeout(() => {
        if (!editorRef.current) return;
        const lines = (match.id === selectedPiece?.id ? draftContent : match.content).split('\n');
        let charPos = 0;
        for (let i = 0; i < Math.max(0, diag.line - 1) && i < lines.length; i++) {
          charPos += lines[i].length + 1;
        }
        editorRef.current.focus();
        editorRef.current.setSelectionRange(charPos, charPos);
      }, 30);
    }
  };

  const activeDiff = useMemo(
    () => correctionResult?.diffs.find((d) => d.path === activeDiffPath) || correctionResult?.diffs[0] || null,
    [correctionResult, activeDiffPath]
  );

  const lineCount = useMemo(() => Math.max(1, draftContent.split('\n').length), [draftContent]);

  return (
    <div className="space-y-5">
      {/* Studio Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="text-xs font-mono uppercase tracking-wide text-slate-500">
            CREATIVE CODE WORKBENCH · {appName}
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Code Studio &amp; Correcting Engine
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Edit any file with instant Undo/Redo, run isolated sandbox diagnostics, and apply
            verified Headless (No LLM) or LLM code corrections with side-by-side diff review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Workspace Undo / Redo */}
          <button
            type="button"
            onClick={onUndoWorkspace}
            disabled={!canUndoWorkspace}
            title="Undo last workspace change"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo Workspace
          </button>
          <button
            type="button"
            onClick={onRedoWorkspace}
            disabled={!canRedoWorkspace}
            title="Redo workspace change"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" />
            Redo
          </button>

          {/* Runtime Mode Switch */}
          <div
            role="group"
            aria-label="Code corrector runtime mode"
            className="inline-flex rounded-md border border-slate-200 bg-white p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeRuntimeMode('headless')}
              className={`min-h-[36px] rounded px-3 text-xs font-medium ${
                runtimeMode === 'headless'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Headless (No LLM)
            </button>
            <button
              type="button"
              onClick={() => onChangeRuntimeMode('llm')}
              className={`min-h-[36px] rounded px-3 text-xs font-medium ${
                runtimeMode === 'llm'
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              With LLM
            </button>
          </div>
        </div>
      </div>

      {studioError && (
        <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{studioError}</span>
        </div>
      )}

      {studioNotice && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
            {studioNotice}
          </span>
          {lastAppliedBeforeFiles && (
            <button
              type="button"
              onClick={handleUndoLastCorrection}
              className="inline-flex items-center gap-1 rounded border border-teal-300 bg-white px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo Patch
            </button>
          )}
        </div>
      )}

      {/* 3-Pane Studio Layout */}
      <div className="grid gap-4 lg:grid-cols-[240px_1fr_320px]">
        {/* PANE 1: File Explorer */}
        <div className="flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Files ({pieces.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowNewFile((v) => !v)}
                title="New file"
                className="flex h-8 w-8 items-center justify-center rounded text-slate-600 hover:bg-slate-100"
              >
                <FilePlus2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Upload files"
                className="flex h-8 w-8 items-center justify-center rounded text-slate-600 hover:bg-slate-100"
              >
                <Upload className="h-4 w-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onUploadLocalFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
            </div>
          </div>

          {showNewFile && (
            <div className="border-b border-slate-200 bg-slate-50 p-2.5 space-y-2">
              <input
                type="text"
                value={newFilePath}
                onChange={(e) => setNewFilePath(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateNewFile()}
                placeholder="src/helper.ts"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
              />
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleCreateNewFile}
                  className="flex-1 rounded bg-blue-700 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewFile(false)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="border-b border-slate-200 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder="Filter files..."
                className="w-full rounded border border-slate-200 bg-slate-50 pl-8 pr-2.5 py-1.5 text-xs text-slate-800 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-[540px] flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredPieces.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">
                No files loaded yet. Create a new file, upload from disk, or grab from GitHub/arXiv.
              </div>
            ) : (
              filteredPieces.map((piece) => {
                const active = piece.id === selectedPiece?.id;
                const displayPath = piece.normalizedPath || piece.name;
                return (
                  <div
                    key={piece.id}
                    className={`group flex items-center justify-between gap-1 px-2.5 py-2 text-xs ${
                      active ? 'bg-blue-50 text-blue-900 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPieceId(piece.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <FileCode2 className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-blue-700' : 'text-slate-400'}`} />
                      <span className="font-mono truncate">{displayPath}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePiece(piece.id)}
                      title={`Delete ${displayPath}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* PANE 2: Code Editor + Diff Review */}
        <div className="flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden min-w-0">
          {/* Editor Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Code2 className="h-4 w-4 text-slate-500 shrink-0" />
              <span className="font-mono text-xs font-semibold text-slate-900 truncate">
                {selectedPiece ? selectedPiece.normalizedPath || selectedPiece.name : 'No file selected'}
              </span>
              {isDirty && (
                <span className="font-mono text-[11px] font-semibold text-amber-700">• Unsaved</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleUndoFileEdit}
                disabled={activeHistory.past.length === 0}
                title="Undo edit in this file"
                className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
              <button
                type="button"
                onClick={handleRedoFileEdit}
                disabled={activeHistory.future.length === 0}
                title="Redo edit in this file"
                className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Redo2 className="h-3.5 w-3.5" />
                Redo
              </button>
              {isDirty && (
                <button
                  type="button"
                  onClick={handleRevertActiveFile}
                  title="Revert unsaved edits"
                  className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Revert
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveActiveFile}
                disabled={!selectedPiece || !isDirty}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                Save File
              </button>
            </div>
          </div>

          {/* Pending Diff Review Banner if Code Corrector produced diffs */}
          {correctionResult && correctionResult.diffs.length > 0 && (
            <div className="border-b border-blue-200 bg-blue-50/70 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-blue-950">
                  Proposed Code Correction ({correctionResult.diffs.length} file(s) ·{' '}
                  {correctionResult.verified ? 'Sandbox Verified' : 'Review Recommended'})
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplyCorrection}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Apply Patch
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCorrectionResult(null);
                      setActiveDiffPath(null);
                    }}
                    className="min-h-[34px] rounded border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Discard
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {correctionResult.diffs.map((d) => (
                  <button
                    key={d.path}
                    type="button"
                    onClick={() => setActiveDiffPath(d.path)}
                    className={`rounded px-2.5 py-1 font-mono text-[11px] ${
                      activeDiff?.path === d.path
                        ? 'bg-blue-700 text-white'
                        : 'bg-white border border-slate-200 text-slate-700'
                    }`}
                  >
                    {d.path} (+{d.linesAdded}/-{d.linesRemoved})
                  </button>
                ))}
              </div>

              {activeDiff && (
                <div className="grid gap-2 md:grid-cols-2">
                  <div>
                    <div className="text-[11px] font-mono text-slate-500 mb-1">Before</div>
                    <pre className="max-h-48 overflow-auto rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-700">
                      {activeDiff.before || '(new file)'}
                    </pre>
                  </div>
                  <div>
                    <div className="text-[11px] font-mono text-teal-700 mb-1">After Correction</div>
                    <pre className="max-h-48 overflow-auto rounded border border-teal-200 bg-white p-2.5 font-mono text-[11px] text-slate-900">
                      {activeDiff.after || '(deleted)'}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Line-Numbered Code Editor */}
          {selectedPiece ? (
            <div className="flex flex-1 min-h-[460px] bg-slate-950 text-slate-100 font-mono text-xs">
              <div
                aria-hidden="true"
                className="select-none border-r border-slate-800 bg-slate-900/70 px-2.5 py-3 text-right text-slate-500 tabular-nums leading-6"
              >
                {Array.from({ length: Math.min(lineCount, 2000) }, (_, i) => (
                  <div key={i}>{i + 1}</div>
                ))}
              </div>
              <textarea
                ref={editorRef}
                value={draftContent}
                onChange={(e) => handleEditorChange(e.target.value)}
                spellCheck={false}
                className="min-h-[460px] w-full flex-1 resize-none bg-transparent p-3 leading-6 text-slate-100 focus:outline-none"
              />
            </div>
          ) : (
            <div className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center text-sm text-slate-500">
              Select a file on the left or create a new file to start editing.
            </div>
          )}
        </div>

        {/* PANE 3: Code Correcting Engine & Sandbox Diagnostics */}
        <div className="flex flex-col gap-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-700">
                <Wrench className="h-3.5 w-3.5 text-blue-700" />
                Code Correcting Engine
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                {runtimeMode === 'headless' ? 'Zero-LLM' : 'LLM Assisted'}
              </span>
            </div>

            <div className="space-y-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`flex w-full flex-col rounded border px-3 py-2 text-left transition-colors ${
                    preset === p.id
                      ? 'border-blue-600 bg-blue-50/70 text-blue-950'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className="text-xs font-semibold">{p.label}</span>
                  <span className="text-[11px] text-slate-500">{p.desc}</span>
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Optional instructions (e.g. fix failing test in math.ts, clean JSON commas, add input guard)..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleRunAudit}
                disabled={auditing || solverFiles.length === 0}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {auditing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Audit Sandbox
              </button>
              <button
                type="button"
                onClick={handleRunCodeCorrector}
                disabled={correcting || solverFiles.length === 0}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {correcting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Correct Code
              </button>
            </div>
          </div>

          {/* Sandbox Diagnostics List */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Sandbox Diagnostics
              </span>
              {auditReport && (
                <span
                  className={`font-mono text-xs font-semibold ${
                    auditReport.compileOk ? 'text-teal-700' : 'text-red-700'
                  }`}
                >
                  {auditReport.compileOk ? 'PASS' : `${auditReport.diagnostics.length} ISSUE(S)`}
                </span>
              )}
            </div>

            {!auditReport ? (
              <p className="text-xs text-slate-500">
                Click <strong>Audit Sandbox</strong> to check TypeScript/JS compilation, JSON
                syntax, relative imports, and unit tests in an isolated sandbox.
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {auditReport.commandLabel} · {auditReport.durationMs}ms
                  {typeof auditReport.testsPassed === 'number'
                    ? ` · ${auditReport.testsPassed}/${auditReport.testsTotal ?? auditReport.testsPassed} tests`
                    : ''}
                </div>

                {auditReport.diagnostics.length === 0 ? (
                  <div className="flex items-center gap-2 rounded border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-800">
                    <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                    Clean build &amp; checks — zero diagnostics.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto space-y-1.5">
                    {auditReport.diagnostics.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleJumpToDiagnostic(d)}
                        className="w-full rounded border border-red-200 bg-red-50/60 p-2.5 text-left hover:bg-red-50"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-red-800">
                          <span className="truncate font-semibold">
                            {d.file}:{d.line}:{d.column}
                          </span>
                          <span className="uppercase shrink-0">{d.source}</span>
                        </div>
                        <p className="mt-1 text-xs text-slate-800 break-words">{d.message}</p>
                      </button>
                    ))}
                  </div>
                )}

                {(auditReport.stderr || auditReport.stdout) && (
                  <details className="text-xs">
                    <summary className="cursor-pointer font-medium text-slate-600 hover:text-slate-900">
                      Sandbox Console Output
                    </summary>
                    <pre className="mt-1.5 max-h-40 overflow-auto rounded bg-slate-950 p-2.5 font-mono text-[11px] text-slate-200">
                      {[auditReport.stdout, auditReport.stderr].filter(Boolean).join('\n').trim()}
                    </pre>
                  </details>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
