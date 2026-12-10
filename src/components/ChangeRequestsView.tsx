import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Layers,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import type {
  AiWorkspaceAction,
  AssembledApp,
  ChangeRequestMessage,
  ChangeRequestPriority,
  ChangeRequestStatus,
  ChangeRequestThread,
  EngineRuntimeMode,
  MeshPiece,
  SuggestedLayoutConfig,
} from '../types/automind';
import { buildSuggestedAppHtml } from '../utils/autoAssembler';
import { interpretHeadlessChatRequest } from '../utils/headlessCommandEngine';
import { PreviewStage } from './PreviewStage';

interface ChangeRequestsViewProps {
  appName: string;
  userDisplayName: string;
  runtimeMode: EngineRuntimeMode;
  pieces: MeshPiece[];
  assembled: AssembledApp;
  suggestedLayout: SuggestedLayoutConfig;
  threads: ChangeRequestThread[];
  isImporting: boolean;
  importProgress: string | null;
  canUndoAiChange: boolean;
  onChangeRuntimeMode: (mode: EngineRuntimeMode) => void;
  onChangeThreads: React.Dispatch<React.SetStateAction<ChangeRequestThread[]>>;
  onApplyAiActions: (actions: AiWorkspaceAction[]) => string[];
  onUndoLastAiChange: () => void;
  onUploadLocalFiles: (files: FileList, stayOnCurrentPage?: boolean) => Promise<void>;
  onGoToAssembler: () => void;
  onGoToTestRunner: () => void;
}

const STATUS_META: Record<
  ChangeRequestStatus,
  { label: string; colorClass: string; icon: typeof Circle }
> = {
  open: { label: 'Open', colorClass: 'text-blue-700', icon: Circle },
  'in-progress': { label: 'In Progress', colorClass: 'text-amber-700', icon: Clock },
  done: { label: 'Done', colorClass: 'text-teal-700', icon: CheckCircle2 },
};

const QUICK_PROMPTS = [
  'Add a new Settings page with theme, notifications, and profile preferences',
  'Move the main screen first and switch navigation to bottom tabs',
  'Add a Swarm Overview page showing active agents, status cards, and controls',
  'Add front-end navigation buttons connecting our main screens together',
];

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function makeThreadTitleFromPrompt(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 54) return cleaned;
  return `${cleaned.slice(0, 51)}...`;
}

export const ChangeRequestsView: React.FC<ChangeRequestsViewProps> = ({
  appName,
  userDisplayName,
  runtimeMode,
  pieces,
  assembled,
  suggestedLayout,
  threads,
  isImporting,
  importProgress,
  canUndoAiChange,
  onChangeRuntimeMode,
  onChangeThreads,
  onApplyAiActions,
  onUndoLastAiChange,
  onUploadLocalFiles,
  onGoToAssembler,
  onGoToTestRunner,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(threads[0]?.id ?? null);
  const [mobileShowDetail, setMobileShowDetail] = useState<boolean>(threads.length > 0);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ChangeRequestStatus>('all');
  const [showNewForm, setShowNewForm] = useState(false);

  // New thread modal/inline form state
  const [newTitle, setNewTitle] = useState('');
  const [newTargetPieceId, setNewTargetPieceId] = useState('');
  const [newPriority, setNewPriority] = useState<ChangeRequestPriority>('normal');

  // Active chat composer state
  const [composerBody, setComposerBody] = useState('');
  const [composerPieceId, setComposerPieceId] = useState('');
  const [applyWithAi, setApplyWithAi] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Optional lazy live preview panel
  const [showPreview, setShowPreview] = useState(false);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [draftPreview, setDraftPreview] = useState<{ source: MeshPiece[]; files: AiWorkspaceAction[] } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Keep selectedId valid when threads change
  useEffect(() => {
    if (threads.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !threads.some((t) => t.id === selectedId)) {
      setSelectedId(threads[0].id);
    }
  }, [threads, selectedId]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === selectedId) ?? null,
    [threads, selectedId]
  );

  // Auto-scroll chat to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThread?.messages.length, isSending]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.targetPieceName ?? '').toLowerCase().includes(q) ||
        t.messages.some((m) => m.body.toLowerCase().includes(q))
      );
    });
  }, [threads, searchQuery, statusFilter]);

  const counts = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let done = 0;
    for (const t of threads) {
      if (t.status === 'open') open++;
      else if (t.status === 'in-progress') inProgress++;
      else done++;
    }
    return { open, inProgress, done, total: threads.length };
  }, [threads]);

  // Lazy preview HTML (only generated when user opens the Live Preview panel)
  const activeDraft = draftPreview?.source === pieces ? draftPreview : null;
  const livePreviewHtml = useMemo(() => {
    if (!showPreview) return '';
    if (suggestedLayout.navItems.some((n) => n.pieceId)) {
      if (!activeDraft) return buildSuggestedAppHtml(appName, suggestedLayout, pieces);
      const changes = new Map(activeDraft.files.map(({ pieceId, code }) => [pieceId, code]));
      const draftPieces = pieces.map((piece) => {
        const code = changes.get(piece.id);
        return code === undefined ? piece : { ...piece, content: code };
      });
      const landingPage = suggestedLayout.navItems.find((item) => item.pieceId && changes.has(item.pieceId));
      const draftLayout = landingPage
        ? { ...suggestedLayout, navItems: suggestedLayout.navItems.map((item) => ({
            ...item, isHome: item.id === landingPage.id,
          })) }
        : suggestedLayout;
      return buildSuggestedAppHtml(appName, draftLayout, draftPieces);
    }
    return assembled.standaloneHtml;
  }, [showPreview, appName, suggestedLayout, pieces, assembled.standaloneHtml, activeDraft]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setRequestError(null);
    await onUploadLocalFiles(files, true);
    e.target.value = '';
    setPreviewRevision((r) => r + 1);
  };

  const handleCreateEmptyThread = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;
    const now = new Date().toISOString();
    const linkedPiece = pieces.find((p) => p.id === newTargetPieceId);
    const created: ChangeRequestThread = {
      id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      status: 'open',
      priority: newPriority,
      targetPieceId: linkedPiece?.id,
      targetPieceName: linkedPiece?.name,
      createdBy: userDisplayName,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    onChangeThreads((prev) => [created, ...prev]);
    setSelectedId(created.id);
    setShowNewForm(false);
    setMobileShowDetail(true);
    setNewTitle('');
    setNewTargetPieceId('');
    setNewPriority('normal');
  };

  const sendMessage = async (overrideText?: string) => {
    const bodyText = (overrideText ?? composerBody).trim();
    if (!bodyText || isSending) return;

    setRequestError(null);
    const now = new Date().toISOString();
    const referencedPiece = pieces.find((p) => p.id === composerPieceId);

    // Auto-create a thread if none is currently selected so the user can just type immediately
    let targetThread = activeThread;
    if (!targetThread) {
      const created: ChangeRequestThread = {
        id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: makeThreadTitleFromPrompt(bodyText),
        status: 'open',
        priority: 'normal',
        targetPieceId: referencedPiece?.id,
        targetPieceName: referencedPiece?.name,
        createdBy: userDisplayName,
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
      onChangeThreads((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setMobileShowDetail(true);
      targetThread = created;
    }

    const threadId = targetThread.id;
    const userMessage: ChangeRequestMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      author: userDisplayName,
      role: applyWithAi ? 'requester' : 'note',
      body: bodyText,
      createdAt: now,
      referencedPieceName: referencedPiece?.name,
    };

    onChangeThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              status: applyWithAi && t.status === 'open' ? 'in-progress' : t.status,
              updatedAt: now,
              messages: [...t.messages, userMessage],
            }
          : t
      )
    );
    setComposerBody('');

    if (!applyWithAi) return;

    setDraftPreview(null);
    setIsSending(true);
    try {
      // HEADLESS MODE (Zero LLM): Interpret commands deterministically & optionally run local sandbox compile/test
      if (runtimeMode === 'headless') {
        const localResult = interpretHeadlessChatRequest(
          bodyText,
          appName,
          pieces,
          suggestedLayout
        );
        const appliedChanges =
          localResult.actions.length > 0 ? onApplyAiActions(localResult.actions) : [];
        let replyBody = localResult.reply;
        if (localResult.previewFiles?.length && suggestedLayout.navItems.some((item) => item.pieceId)) {
          setDraftPreview({ source: pieces, files: localResult.previewFiles });
          setShowPreview(true);
          setPreviewRevision((revision) => revision + 1);
          replyBody += '\n\nThe Live Preview panel is showing the proposed workspace.';
        }

        if (localResult.runSandboxMode && pieces.length > 0) {
          const execRes = await fetch('/api/solver/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: localResult.runSandboxMode,
              files: pieces.map((p) => ({
                path: p.normalizedPath || p.name,
                content: p.content,
                pieceId: p.id,
              })),
            }),
          });
          const execData = (await execRes.json().catch(() => ({}))) as {
            execution?: {
              ok: boolean;
              exitCode: number;
              commandLabel: string;
              durationMs: number;
              stdout: string;
              stderr: string;
              testsPassed?: number;
              testsTotal?: number;
            };
            error?: string;
          };
          if (!execRes.ok) {
            throw new Error(execData.error || 'Headless sandbox check failed.');
          }
          if (execData.execution) {
            const ex = execData.execution;
            const summaryLine =
              typeof ex.testsTotal === 'number'
                ? `${ex.testsPassed ?? 0}/${ex.testsTotal} tests passed`
                : ex.ok
                ? 'Passed'
                : `Failed (exit ${ex.exitCode})`;
            const logPreview = (ex.stderr || ex.stdout || '').trim().slice(0, 600);
            replyBody = `Headless Verification (${ex.commandLabel}, ${ex.durationMs}ms): ${summaryLine}.${
              logPreview ? `\n\n${logPreview}` : ''
            }`;
          }
        }

        if (appliedChanges.length > 0) {
          setPreviewRevision((r) => r + 1);
        }

        const replyTime = new Date().toISOString();
        const headlessMessage: ChangeRequestMessage = {
          id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          author: 'Headless Engine (No LLM)',
          role: 'assistant',
          body: replyBody,
          createdAt: replyTime,
          appliedChanges: appliedChanges.length > 0 ? appliedChanges : undefined,
        };

        onChangeThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  status: appliedChanges.length > 0 ? 'done' : t.status,
                  updatedAt: replyTime,
                  messages: [...t.messages, headlessMessage],
                }
              : t
          )
        );
        return;
      }

      // WITH LLM MODE: Send to server-side Gemini assistant
      const targetPieceIdToSend = referencedPiece?.id ?? targetThread.targetPieceId;
      const response = await fetch('/api/requests/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: bodyText,
          threadTitle: targetThread.title,
          targetPieceId: targetPieceIdToSend,
          history: [...targetThread.messages, userMessage].slice(-10).map((m) => ({
            role: m.role,
            author: m.author,
            body: m.body,
            appliedChanges: m.appliedChanges,
          })),
          workspace: {
            appName,
            navStyle: suggestedLayout.navStyle,
            showBrandHeader: suggestedLayout.showBrandHeader,
            navItems: suggestedLayout.navItems,
            screenLinks: suggestedLayout.screenLinks,
            pieces: pieces.map((p) => ({
              id: p.id,
              name: p.name,
              role: p.role,
              layer: p.layer,
              included: p.included,
              byteSize: p.byteSize,
              content: p.content,
            })),
          },
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        reply?: string;
        actions?: AiWorkspaceAction[];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(
          payload.error || `Request failed (HTTP ${response.status}). Please try again.`
        );
      }

      const actions = Array.isArray(payload.actions) ? payload.actions : [];
      const appliedChanges = actions.length > 0 ? onApplyAiActions(actions) : [];

      if (appliedChanges.length > 0) {
        setPreviewRevision((r) => r + 1);
      }

      const replyTime = new Date().toISOString();
      const assistantMessage: ChangeRequestMessage = {
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        author: 'Builder Assistant (LLM)',
        role: 'assistant',
        body:
          payload.reply ||
          (appliedChanges.length > 0
            ? 'Applied your requested changes to the workspace.'
            : 'Reviewed your request.'),
        createdAt: replyTime,
        appliedChanges: appliedChanges.length > 0 ? appliedChanges : undefined,
      };

      onChangeThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                status: appliedChanges.length > 0 ? 'done' : t.status,
                updatedAt: replyTime,
                messages: [...t.messages, assistantMessage],
              }
            : t
        )
      );
    } catch (err) {
      setRequestError(
        err instanceof Error ? err.message : 'Unable to reach the request assistant.'
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleUpdateStatus = (threadId: string, status: ChangeRequestStatus) => {
    onChangeThreads((prev) =>
      prev.map((t) =>
        t.id === threadId ? { ...t, status, updatedAt: new Date().toISOString() } : t
      )
    );
  };

  const handleTogglePriority = (threadId: string) => {
    onChangeThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              priority: t.priority === 'high' ? 'normal' : 'high',
              updatedAt: new Date().toISOString(),
            }
          : t
      )
    );
  };

  const handleDeleteThread = (threadId: string) => {
    onChangeThreads((prev) => prev.filter((t) => t.id !== threadId));
    setConfirmDeleteId(null);
    if (selectedId === threadId) {
      const remaining = threads.filter((t) => t.id !== threadId);
      setSelectedId(remaining[0]?.id ?? null);
      if (remaining.length === 0) setMobileShowDetail(false);
    }
  };

  const handleExportMarkdown = () => {
    const lines: string[] = [
      `# ${appName} — Change Requests`,
      `Exported: ${new Date().toLocaleString()}`,
      '',
    ];
    for (const t of threads) {
      lines.push(`## ${t.title}`);
      lines.push(
        `Status: ${STATUS_META[t.status].label} | Priority: ${t.priority}${
          t.targetPieceName ? ` | File: ${t.targetPieceName}` : ''
        }`
      );
      lines.push('');
      for (const m of t.messages) {
        lines.push(`- **${m.author}** (${m.role}, ${new Date(m.createdAt).toLocaleString()}): ${m.body}`);
        if (m.appliedChanges && m.appliedChanges.length > 0) {
          for (const change of m.appliedChanges) {
            lines.push(`  - Applied: ${change}`);
          }
        }
      }
      lines.push('');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'automind';
    a.href = url;
    a.download = `${slug}-change-requests.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const screenCount = useMemo(
    () => pieces.filter((p) => p.role === 'screen').length,
    [pieces]
  );

  return (
    <div className="space-y-4">
      {/* Hidden local file/ZIP/JSON uploader */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".zip,.json,.js,.jsx,.ts,.tsx,.html,.css,.md,.txt,.py"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Change Requests
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Upload your files, ZIP, or JSON and describe pages to add, move, link, or update in plain words.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <Upload className="h-4 w-4 text-blue-700" />
            <span>{isImporting ? 'Uploading...' : 'Upload Files / ZIP'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border px-3.5 py-2 text-sm font-medium transition-colors ${
              showPreview
                ? 'border-blue-300 bg-blue-50 text-blue-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {showPreview ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            <span>{showPreview ? 'Hide Preview' : 'Live Preview'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowNewForm((v) => !v);
              setMobileShowDetail(false);
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-4 w-4" />
            <span>New Thread</span>
          </button>
        </div>
      </div>

      {/* Workspace Summary & Quick Actions Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-semibold text-slate-900">{appName}</span>
          <span className="font-mono tabular-nums">
            {pieces.length} {pieces.length === 1 ? 'file' : 'files'} · {screenCount}{' '}
            {screenCount === 1 ? 'page' : 'pages'}
          </span>
          <span className="font-mono tabular-nums text-slate-500">
            Nav: {suggestedLayout.navStyle} ({suggestedLayout.navItems.length})
          </span>
          <span className="font-mono tabular-nums text-slate-500">
            {counts.open} open · {counts.inProgress} in progress · {counts.done} done
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUndoAiChange && (
            <button
              type="button"
              onClick={() => {
                onUndoLastAiChange();
                setPreviewRevision((r) => r + 1);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo Last Change
            </button>
          )}
          <button
            type="button"
            onClick={onGoToAssembler}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Layers className="h-3.5 w-3.5" />
            Assembler
          </button>
          <button
            type="button"
            onClick={onGoToTestRunner}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Play className="h-3.5 w-3.5" />
            Test Runner
          </button>
          {threads.length > 0 && (
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export .md
            </button>
          )}
        </div>
      </div>

      {/* Upload Progress Banner */}
      {isImporting && importProgress && (
        <div className="flex items-center gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span>{importProgress}</span>
        </div>
      )}

      {/* Optional Collapsible Live Preview Stage */}
      {showPreview && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <PreviewStage
            iframeKey={`req-preview-${previewRevision}-${pieces.length}-${suggestedLayout.navStyle}-${suggestedLayout.navItems.length}`}
            title={`${appName} Live Preview`}
            srcDoc={livePreviewHtml}
            defaultHeight="standard"
            metaText={`${activeDraft ? 'Proposed edits' : 'Live App Preview'} · ${appName} (${suggestedLayout.navItems.length} nav items)`}
          />
        </div>
      )}

      {/* Optional New Thread Form */}
      {showNewForm && (
        <form
          onSubmit={handleCreateEmptyThread}
          className="rounded-lg border border-blue-200 bg-white p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Start a New Request Thread</h2>
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              Cancel
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Thread Title
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Add Swarm Dashboard & Reorder Tabs"
                className="w-full min-h-[44px] rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Focus File (optional)
              </label>
              <select
                value={newTargetPieceId}
                onChange={(e) => setNewTargetPieceId(e.target.value)}
                className="w-full min-h-[44px] rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">Whole app</option>
                {pieces.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={newPriority === 'high'}
                onChange={(e) => setNewPriority(e.target.checked ? 'high' : 'normal')}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              Mark as high priority
            </label>
            <button
              type="submit"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Create Thread
            </button>
          </div>
        </form>
      )}

      {/* Main Master / Detail Studio Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Thread List Sidebar (Hidden on mobile when viewing active chat, unless no threads) */}
        <section
          className={`lg:col-span-4 flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden ${
            mobileShowDetail && threads.length > 0 ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="border-b border-slate-200 p-3 space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search requests..."
                className="w-full min-h-[42px] rounded-md border border-slate-300 bg-slate-50 pl-9 pr-3 py-1.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-md bg-slate-100 p-0.5 text-xs">
              {(['all', 'open', 'in-progress', 'done'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[34px] rounded px-2 py-1 font-medium transition-colors ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st === 'all'
                    ? 'All'
                    : st === 'open'
                    ? 'Open'
                    : st === 'in-progress'
                    ? 'Active'
                    : 'Done'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto max-h-[460px] lg:max-h-[600px]">
            {filteredThreads.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500 space-y-2">
                <MessageSquare className="mx-auto h-7 w-7 text-slate-300" />
                <p className="font-medium text-slate-700">
                  {threads.length === 0 ? 'No request threads yet' : 'No matching requests'}
                </p>
                <p className="text-xs text-slate-500">
                  Type a change request in the chat box to start building immediately.
                </p>
              </div>
            ) : (
              filteredThreads.map((thread) => {
                const active = thread.id === selectedId;
                const statusInfo = STATUS_META[thread.status];
                const StatusIcon = statusInfo.icon;
                const lastMsg = thread.messages[thread.messages.length - 1];
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(thread.id);
                      setMobileShowDetail(true);
                      setRequestError(null);
                    }}
                    className={`w-full text-left p-3.5 transition-colors ${
                      active
                        ? 'bg-blue-50/70 border-l-2 border-l-blue-700'
                        : 'hover:bg-slate-50 border-l-2 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-sm text-slate-900 line-clamp-1">
                        {thread.title}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {formatRelativeTime(thread.updatedAt)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                      <span className={`inline-flex items-center gap-1 font-medium ${statusInfo.colorClass}`}>
                        <StatusIcon className="h-3.5 w-3.5" />
                        {statusInfo.label}
                      </span>
                      {thread.priority === 'high' && (
                        <span className="font-semibold text-red-700">High Priority</span>
                      )}
                      {thread.targetPieceName && (
                        <span className="truncate font-mono text-[11px] text-slate-500 max-w-[150px]">
                          {thread.targetPieceName}
                        </span>
                      )}
                    </div>
                    {lastMsg && (
                      <p className="mt-1.5 text-xs text-slate-500 line-clamp-2">{lastMsg.body}</p>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Active Chat Workspace */}
        <section
          className={`lg:col-span-8 flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden min-h-[520px] lg:min-h-[640px] ${
            !mobileShowDetail && threads.length > 0 ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Thread Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              {threads.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMobileShowDetail(false)}
                  aria-label="Back to request list"
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md text-slate-600 hover:bg-slate-200/70 lg:hidden -ml-2"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-slate-900">
                  {activeThread ? activeThread.title : `Ask for Changes to ${appName}`}
                </h2>
                <p className="text-xs text-slate-500 truncate">
                  {activeThread
                    ? activeThread.targetPieceName
                      ? `Focused on ${activeThread.targetPieceName}`
                      : `Opened by ${activeThread.createdBy}`
                    : 'Describe a new page, move screens around, or edit your uploaded files by words.'}
                </p>
              </div>
            </div>

            {activeThread && (
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <select
                  aria-label="Request status"
                  value={activeThread.status}
                  onChange={(e) =>
                    handleUpdateStatus(activeThread.id, e.target.value as ChangeRequestStatus)
                  }
                  className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
                >
                  <option value="open">Open</option>
                  <option value="in-progress">In Progress</option>
                  <option value="done">Done</option>
                </select>

                <button
                  type="button"
                  onClick={() => handleTogglePriority(activeThread.id)}
                  className={`min-h-[38px] rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    activeThread.priority === 'high'
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {activeThread.priority === 'high' ? 'High Priority' : 'Normal'}
                </button>

                {confirmDeleteId === activeThread.id ? (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleDeleteThread(activeThread.id)}
                      className="min-h-[38px] rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(activeThread.id)}
                    aria-label="Delete request thread"
                    className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md border border-slate-300 bg-white text-slate-500 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Chat Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/40">
            {(!activeThread || activeThread.messages.length === 0) && (
              <div className="mx-auto max-w-xl py-4 space-y-4">
                <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Sparkles className="h-4 w-4 text-blue-700" />
                    <span>Request changes in plain words</span>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {pieces.length === 0
                      ? 'Upload your swarm, ZIP, or JSON files with the button above — or just describe a page you want to create from scratch.'
                      : `You have ${pieces.length} file${pieces.length === 1 ? '' : 's'} loaded in ${appName}. Tell me what page to add, what to move around, or how to link screens together.`}
                  </p>
                  {pieces.length === 0 && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                      >
                        <Upload className="h-4 w-4" />
                        Upload ZIP, JSON, or Project Files
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Try asking
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {QUICK_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={isSending}
                        onClick={() => sendMessage(prompt)}
                        className="rounded-lg border border-slate-200 bg-white p-3 text-left text-xs text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/40 disabled:opacity-50"
                      >
                        “{prompt}”
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeThread?.messages.map((msg) => {
              const isUser = msg.role === 'requester';
              const isAssistant = msg.role === 'assistant';
              const isNote = msg.role === 'note';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[82%] rounded-lg border px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : isAssistant
                        ? 'border-slate-200 bg-white text-slate-900'
                        : isNote
                        ? 'border-amber-200 bg-amber-50/80 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-900'
                    }`}
                  >
                    <div
                      className={`mb-1 flex flex-wrap items-center gap-x-2 text-[11px] ${
                        isUser ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      <span className="font-semibold">
                        {isAssistant ? 'Builder Assistant' : msg.author}
                      </span>
                      {isNote && <span className="font-medium text-amber-800">· Note only</span>}
                      {msg.referencedPieceName && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <FileCode2 className="h-3 w-3" />
                          {msg.referencedPieceName}
                        </span>
                      )}
                      <span>· {formatRelativeTime(msg.createdAt)}</span>
                    </div>

                    <p className="whitespace-pre-wrap break-words">{msg.body}</p>

                    {msg.appliedChanges && msg.appliedChanges.length > 0 && (
                      <div className="mt-3 rounded-md border border-teal-200 bg-teal-50/80 p-2.5 text-xs text-teal-900 space-y-1">
                        <div className="font-semibold text-teal-800">
                          Applied to {appName}
                        </div>
                        <ul className="space-y-1">
                          {msg.appliedChanges.map((change, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <Check className="h-3.5 w-3.5 mt-0.5 text-teal-700 shrink-0" />
                              <span>{change}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {isSending && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
                  <span>Updating your app based on your request...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Real API Error Strip */}
          {requestError && (
            <div className="flex items-center justify-between gap-3 border-t border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
              <span>{requestError}</span>
              <button
                type="button"
                onClick={() => setRequestError(null)}
                className="font-semibold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="border-t border-slate-200 bg-white p-3 sm:p-4 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-md bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setApplyWithAi(true);
                      onChangeRuntimeMode('llm');
                    }}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
                      applyWithAi && runtimeMode === 'llm'
                        ? 'bg-white text-blue-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    With LLM
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setApplyWithAi(true);
                      onChangeRuntimeMode('headless');
                    }}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
                      applyWithAi && runtimeMode === 'headless'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Headless (No LLM)
                  </button>
                  <button
                    type="button"
                    onClick={() => setApplyWithAi(false)}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
                      !applyWithAi
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Note Only
                  </button>
                </div>
              </div>

              {pieces.length > 0 && (
                <select
                  aria-label="Reference a specific file"
                  value={composerPieceId}
                  onChange={(e) => setComposerPieceId(e.target.value)}
                  className="min-h-[36px] max-w-[210px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
                >
                  <option value="">All project files</option>
                  {pieces.map((p) => (
                    <option key={p.id} value={p.id}>
                      Focus: {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={composerBody}
                onChange={(e) => setComposerBody(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  !applyWithAi
                    ? 'Write a change note or reminder for this thread...'
                    : runtimeMode === 'headless'
                    ? 'Headless command (no LLM): "add a Settings page", "switch to bottom tabs", "run tests", or "help"...'
                    : 'Talk to the LLM or describe a page to add, move screens around, link pages, or edit a file...'
                }
                className="flex-1 resize-none rounded-md border border-slate-300 bg-white px-3 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSending || !composerBody.trim()}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 shrink-0"
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">{applyWithAi ? 'Apply' : 'Post'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
