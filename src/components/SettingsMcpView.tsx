import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FolderSync,
  Loader2,
  Power,
  RefreshCw,
  Server,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type {
  AppRuntimeSettings,
  EngineRuntimeMode,
  McpServerStatus,
  MeshPiece,
  SolverFile,
  SolverRunnerKind,
} from '../types/automind';

interface SettingsMcpViewProps {
  appName: string;
  pieces: MeshPiece[];
  settings: AppRuntimeSettings;
  onChangeSettings: (next: AppRuntimeSettings) => void;
  onPullFilesFromMcp: (files: SolverFile[]) => void;
  onGoToSolver: () => void;
  onGoToRequests: () => void;
}

function piecesToFiles(pieces: MeshPiece[]): SolverFile[] {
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
    if (seen.has(relPath)) relPath = `${out.length}_${relPath}`;
    seen.add(relPath);
    out.push({ path: relPath, content: p.content || '', pieceId: p.id });
  }
  return out;
}

export const SettingsMcpView: React.FC<SettingsMcpViewProps> = ({
  appName,
  pieces,
  settings,
  onChangeSettings,
  onPullFilesFromMcp,
  onGoToSolver,
  onGoToRequests,
}) => {
  const [mcpStatus, setMcpStatus] = useState<McpServerStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const endpointUrl = `${origin}${mcpStatus?.endpointPath || '/api/mcp'}`;

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    setMcpError(null);
    try {
      const res = await fetch('/api/mcp/status');
      const data = (await res.json()) as McpServerStatus;
      if (!res.ok) throw new Error('Failed to load MCP server status.');
      setMcpStatus(data);
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Unable to reach MCP server.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      window.setTimeout(() => {
        setCopiedField((curr) => (curr === key ? null : curr));
      }, 2000);
    } catch {
      // Clipboard blocked in iframe fallback ignored
    }
  };

  const handleToggleMcp = async () => {
    if (!mcpStatus) return;
    setBusyAction('toggle');
    setMcpError(null);
    try {
      const nextEnabled = !mcpStatus.enabled;
      const res = await fetch('/api/mcp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const updated = (await res.json()) as McpServerStatus;
      setMcpStatus(updated);

      // Immediately sync active workspace files when turning MCP ON
      if (nextEnabled && pieces.length > 0) {
        const syncRes = await fetch('/api/mcp/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appName, files: piecesToFiles(pieces) }),
        });
        if (syncRes.ok) {
          setMcpStatus((await syncRes.json()) as McpServerStatus);
        }
      }
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Could not update MCP server state.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncWorkspace = async () => {
    setBusyAction('sync');
    setMcpError(null);
    try {
      const res = await fetch('/api/mcp/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appName, files: piecesToFiles(pieces) }),
      });
      const updated = (await res.json()) as McpServerStatus;
      setMcpStatus(updated);
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Failed to sync workspace to MCP.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePullFromMcp = async () => {
    setBusyAction('pull');
    setMcpError(null);
    try {
      const res = await fetch('/api/mcp/files');
      const data = (await res.json()) as { files?: SolverFile[] };
      if (Array.isArray(data.files) && data.files.length > 0) {
        onPullFilesFromMcp(data.files);
      } else {
        setMcpError('No synced files are currently stored on the MCP server.');
      }
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Failed to pull files from MCP.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRotateToken = async () => {
    setBusyAction('rotate');
    setMcpError(null);
    try {
      const res = await fetch('/api/mcp/token/rotate', { method: 'POST' });
      const updated = (await res.json()) as McpServerStatus;
      setMcpStatus(updated);
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Could not rotate MCP token.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestMcpHandshake = async () => {
    if (!mcpStatus) return;
    setBusyAction('test');
    setMcpError(null);
    setTestResult(null);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${mcpStatus.token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {},
        }),
      });
      const payload = await res.json();
      setTestResult(JSON.stringify(payload, null, 2));
      void fetchStatus();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'MCP handshake test failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const clientConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        'automind-studio': {
          transport: 'http',
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${mcpStatus?.token || '<token>'}`,
          },
        },
      },
    },
    null,
    2
  );

  const setRuntimeMode = (runtimeMode: EngineRuntimeMode) => {
    onChangeSettings({ ...settings, runtimeMode });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Settings &amp; MCP Server
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Switch between Headless (Zero LLM) and LLM modes, configure defaults, and turn on the built-in MCP server so external AI agents can connect to your workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onGoToRequests}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Open Chat
          </button>
          <button
            type="button"
            onClick={onGoToSolver}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Terminal className="h-3.5 w-3.5" />
            Assignment Engine
          </button>
        </div>
      </div>

      {/* SECTION 1: ENGINE RUNTIME MODE (WITH LLM vs HEADLESS NO-LLM) */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Engine Runtime Mode
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Choose whether Chat and the Assignment Engine run natively without any LLM or connect to the server-side Gemini model.
            </p>
          </div>

          <div
            role="group"
            aria-label="Runtime mode"
            className="inline-flex rounded-md bg-slate-100 p-1 shrink-0 self-start"
          >
            <button
              type="button"
              onClick={() => setRuntimeMode('headless')}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                settings.runtimeMode === 'headless'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              Headless (No LLM)
            </button>
            <button
              type="button"
              onClick={() => setRuntimeMode('llm')}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                settings.runtimeMode === 'llm'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              With LLM
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 pt-1 border-t border-slate-100">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-900">
              Headless Mode (Zero LLM)
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Runs 100% deterministically with zero external LLM calls. Uses native composable repair primitives, local chat commands (add page, reorder nav, switch tabs, link pages, compile/test), isolated sandbox compilation, and the 8-test Acceptance Proof Suite.
            </p>
          </div>
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-900">
              With LLM Mode (Gemini Assistant)
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Enables open natural-language conversation in Chat and open-ended synthesis in the Assignment Engine while keeping all real compilation, testing, and learned memory active. You can switch modes anytime from Chat, Assignment Engine, or here.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-3 border-t border-slate-100">
          <label className="space-y-1 text-xs">
            <span className="block font-medium text-slate-700">Default Verification</span>
            <select
              value={settings.defaultVerifyMode}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  defaultVerifyMode: e.target.value as SolverRunnerKind,
                })
              }
              className="w-full min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-base sm:text-xs text-slate-900"
            >
              <option value="auto">Compile + Tests (Auto)</option>
              <option value="compile">Compile / Syntax Only</option>
              <option value="test">Run Tests Only</option>
              <option value="run">Execute Entrypoint Script</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="block font-medium text-slate-700">Default Max Correction Cycles</span>
            <select
              value={settings.defaultMaxCycles}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  defaultMaxCycles: Number(e.target.value),
                })
              }
              className="w-full min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-base sm:text-xs text-slate-900"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'cycle' : 'cycles'}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2.5 pt-5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={settings.autoSyncMcpWorkspace}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  autoSyncMcpWorkspace: e.target.checked,
                })
              }
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            <span>Auto-sync workspace files to MCP when enabled</span>
          </label>
        </div>
      </section>

      {/* SECTION 2: BUILT-IN MCP SERVER */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-slate-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Built-in MCP Server (Model Context Protocol)
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Turn on AutoMind&apos;s JSON-RPC 2.0 MCP endpoint so external AI assistants can read files, compile, run tests, edit code, and trigger headless repairs directly.
            </p>
          </div>

          <button
            type="button"
            disabled={loadingStatus || busyAction === 'toggle'}
            onClick={handleToggleMcp}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mcpStatus?.enabled
                ? 'bg-teal-700 text-white hover:bg-teal-800'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {busyAction === 'toggle' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Power className="h-4 w-4" />
            )}
            <span>{mcpStatus?.enabled ? 'MCP Server: ON' : 'Turn MCP Server ON'}</span>
          </button>
        </div>

        {mcpError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {mcpError}
          </div>
        )}

        {loadingStatus && !mcpStatus ? (
          <div className="flex items-center gap-2 py-6 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading MCP server configuration...
          </div>
        ) : (
          mcpStatus && (
            <div className="space-y-4 pt-2 border-t border-slate-100">
              {/* Quiet metadata line (zero pills) */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
                <span className={mcpStatus.enabled ? 'font-semibold text-teal-700' : 'text-slate-500'}>
                  State: {mcpStatus.enabled ? 'Listening' : 'Off'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Protocol {mcpStatus.protocolVersion}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {mcpStatus.syncedFileCount} synced {mcpStatus.syncedFileCount === 1 ? 'file' : 'files'} ({mcpStatus.syncedAppName})
                </span>
                <span aria-hidden="true">·</span>
                <span>{mcpStatus.totalCalls} RPC calls</span>
              </div>

              {/* Endpoint URL & Bearer Token */}
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    MCP HTTP Endpoint URL
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={endpointUrl}
                      className="flex-1 min-h-[42px] rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy('url', endpointUrl)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0"
                    >
                      {copiedField === 'url' ? (
                        <Check className="h-3.5 w-3.5 text-teal-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedField === 'url' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Bearer Access Token (Required Header)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type={showToken ? 'text' : 'password'}
                      readOnly
                      value={mcpStatus.token}
                      className="flex-1 min-h-[42px] rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((v) => !v)}
                      aria-label={showToken ? 'Hide token' : 'Show token'}
                      className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                    >
                      {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy('token', mcpStatus.token)}
                      className="inline-flex min-h-[42px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {copiedField === 'token' ? (
                        <Check className="h-3.5 w-3.5 text-teal-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === 'rotate'}
                      onClick={handleRotateToken}
                      title="Generate a new access token"
                      className="inline-flex min-h-[42px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'rotate' ? 'animate-spin' : ''}`} />
                      Rotate
                    </button>
                  </div>
                </div>
              </div>

              {/* Sync / Pull / Live Test Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction === 'sync'}
                  onClick={handleSyncWorkspace}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  <FolderSync className="h-3.5 w-3.5 text-blue-700" />
                  Sync Workspace Now ({pieces.length} files)
                </button>

                <button
                  type="button"
                  disabled={busyAction === 'pull'}
                  onClick={handlePullFromMcp}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Pull MCP Edits to Workspace
                </button>

                <button
                  type="button"
                  disabled={!mcpStatus.enabled || busyAction === 'test'}
                  onClick={handleTestMcpHandshake}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {busyAction === 'test' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Test MCP tools/list
                </button>
              </div>

              {testResult && (
                <div className="rounded-md border border-slate-200 bg-slate-950 text-slate-100 overflow-hidden">
                  <div className="border-b border-slate-800 px-3 py-1.5 font-mono text-[11px] text-slate-300">
                    Live JSON-RPC 2.0 Response (POST /api/mcp · tools/list)
                  </div>
                  <pre className="max-h-56 overflow-auto p-3 font-mono text-xs leading-relaxed">
                    {testResult}
                  </pre>
                </div>
              )}

              {/* Ready-to-copy MCP Client JSON Snippet */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Client Configuration JSON (for External AI Tools)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('snippet', clientConfigSnippet)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copiedField === 'snippet' ? (
                      <Check className="h-3.5 w-3.5 text-teal-700" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedField === 'snippet' ? 'Copied JSON' : 'Copy JSON'}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                  {clientConfigSnippet}
                </pre>
              </div>

              {/* Exposed MCP Tools Directory */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <h3 className="text-xs font-semibold text-slate-800">
                  Exposed MCP Tools ({mcpStatus.tools.length})
                </h3>
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {mcpStatus.tools.map((tool) => (
                    <div
                      key={tool.name}
                      className="py-2 flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-4 text-xs"
                    >
                      <span className="font-mono font-semibold text-slate-900 sm:w-56 shrink-0">
                        {tool.name}
                      </span>
                      <span className="text-slate-600">{tool.description}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )
        )}
      </section>
    </div>
  );
};
