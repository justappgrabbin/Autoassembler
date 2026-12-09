import React, { useCallback, useEffect, useState } from 'react';
import JSZip from 'jszip';
import {
  Brain,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FolderPlus,
  FolderSync,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Package,
  Power,
  RefreshCw,
  Server,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  UserPlus,
  XCircle,
} from 'lucide-react';
import type {
  AgentCredentialSummary,
  AgentScope,
  AppRuntimeSettings,
  EngineRuntimeMode,
  McpServerStatus,
  MeshPiece,
  MultiAgentVerificationReport,
  SharedLearnedSolution,
  SolverFile,
  SolverRunnerKind,
  WorkspaceSummary,
} from '../types/automind';

interface SettingsMcpViewProps {
  appName: string;
  pieces: MeshPiece[];
  settings: AppRuntimeSettings;
  adminToken: string;
  requiresManualAdminToken: boolean;
  activeWorkspaceId: string;
  onChangeAdminToken: (token: string) => void;
  onChangeActiveWorkspaceId: (workspaceId: string) => void;
  onChangeSettings: (next: AppRuntimeSettings) => void;
  onPullFilesFromMcp: (files: SolverFile[]) => void;
  onGoToSolver: () => void;
  onGoToRequests: () => void;
}

const ALL_SCOPES: { id: AgentScope; label: string }[] = [
  { id: 'read', label: 'read' },
  { id: 'write', label: 'write' },
  { id: 'execute', label: 'execute' },
  { id: 'translate', label: 'translate' },
  { id: 'learn', label: 'learn' },
  { id: 'admin', label: 'admin' },
];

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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsMcpView: React.FC<SettingsMcpViewProps> = ({
  appName,
  pieces,
  settings,
  adminToken,
  requiresManualAdminToken,
  activeWorkspaceId,
  onChangeAdminToken,
  onChangeActiveWorkspaceId,
  onChangeSettings,
  onPullFilesFromMcp,
  onGoToSolver,
  onGoToRequests,
}) => {
  const [mcpStatus, setMcpStatus] = useState<McpServerStatus | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [agents, setAgents] = useState<AgentCredentialSummary[]>([]);
  const [sharedLearned, setSharedLearned] = useState<SharedLearnedSolution[]>([]);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);

  // Manual admin token unlock state (used only when MCP_ADMIN_TOKEN env var is set)
  const [manualTokenDraft, setManualTokenDraft] = useState('');

  // Create Workspace state
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [seedWorkspaceWithCurrent, setSeedWorkspaceWithCurrent] = useState(true);

  // Share Workspace state
  const [shareWorkspaceId, setShareWorkspaceId] = useState('');
  const [shareAgentId, setShareAgentId] = useState('');
  const [sharePermission, setSharePermission] = useState<'read' | 'write' | 'revoke'>('write');

  // Create Agent Credential state
  const [newAgentName, setNewAgentName] = useState('');
  const [newAgentScopes, setNewAgentScopes] = useState<AgentScope[]>([
    'read',
    'write',
    'execute',
    'translate',
    'learn',
  ]);
  const [newlyIssuedAgent, setNewlyIssuedAgent] = useState<{
    agent: AgentCredentialSummary;
    token: string;
  } | null>(null);

  // Multi-agent live verification state
  const [verificationReport, setVerificationReport] =
    useState<MultiAgentVerificationReport | null>(null);

  // Self-hosting runtime info & export kit customization
  const [selfHostInfo, setSelfHostInfo] = useState<{
    mode: string;
    nodeVersion: string;
    platform: string;
    arch: string;
    host: string;
    port: number;
    dataDir: string;
    llmConfigured: boolean;
    fixedAdminTokenConfigured: boolean;
    mcpEnabled: boolean;
    uptimeSec: number;
    publicUrl: string | null;
  } | null>(null);
  const [selfHostDomain, setSelfHostDomain] = useState('automind.yourdomain.com');
  const [selfHostPort, setSelfHostPort] = useState('3000');

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const endpointUrl = `${origin}${mcpStatus?.endpointPath || '/api/mcp'}`;

  const authHeaders = useCallback(
    (includeJson = false): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (adminToken) {
        headers.Authorization = `Bearer ${adminToken}`;
      }
      if (includeJson) {
        headers['Content-Type'] = 'application/json';
      }
      return headers;
    },
    [adminToken]
  );

  const fetchAllControlPlane = useCallback(async () => {
    if (!adminToken) {
      setLoadingStatus(false);
      return;
    }
    setLoadingStatus(true);
    setMcpError(null);
    try {
      const headers = authHeaders();
      const [statusRes, wsRes, agentsRes, learnedRes, selfHostRes] = await Promise.all([
        fetch(`/api/mcp/status?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, { headers }),
        fetch('/api/workspaces', { headers }),
        fetch('/api/mcp/agents', { headers }),
        fetch('/api/learning/shared', { headers }),
        fetch('/api/system/self-host', { headers }),
      ]);

      if (statusRes.status === 401 || statusRes.status === 403) {
        throw new Error('Admin Bearer token was rejected. Enter a valid MCP admin token.');
      }

      const statusData = (await statusRes.json()) as McpServerStatus & { error?: string };
      if (!statusRes.ok) {
        throw new Error(statusData.error || 'Failed to load MCP server status.');
      }
      setMcpStatus(statusData);

      if (wsRes.ok) {
        const wsData = (await wsRes.json()) as { workspaces?: WorkspaceSummary[] };
        setWorkspaces(Array.isArray(wsData.workspaces) ? wsData.workspaces : []);
      }
      if (agentsRes.ok) {
        const agentsData = (await agentsRes.json()) as { agents?: AgentCredentialSummary[] };
        setAgents(Array.isArray(agentsData.agents) ? agentsData.agents : []);
      }
      if (learnedRes.ok) {
        const learnedData = (await learnedRes.json()) as { solutions?: SharedLearnedSolution[] };
        setSharedLearned(Array.isArray(learnedData.solutions) ? learnedData.solutions : []);
      }
      if (selfHostRes.ok) {
        const info = await selfHostRes.json();
        setSelfHostInfo(info);
      }
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Unable to reach MCP control plane.');
    } finally {
      setLoadingStatus(false);
    }
  }, [adminToken, activeWorkspaceId, authHeaders]);

  useEffect(() => {
    void fetchAllControlPlane();
  }, [fetchAllControlPlane]);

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
        headers: authHeaders(true),
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const updated = (await res.json()) as McpServerStatus & { error?: string };
      if (!res.ok) throw new Error(updated.error || 'Could not toggle MCP server.');
      setMcpStatus(updated);

      if (nextEnabled && pieces.length > 0) {
        const syncRes = await fetch(
          `/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/sync`,
          {
            method: 'POST',
            headers: authHeaders(true),
            body: JSON.stringify({ appName, files: piecesToFiles(pieces) }),
          }
        );
        if (syncRes.ok) {
          const syncPayload = (await syncRes.json()) as { status?: McpServerStatus };
          if (syncPayload.status) setMcpStatus(syncPayload.status);
          void fetchAllControlPlane();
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
      const res = await fetch(`/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/sync`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ appName, files: piecesToFiles(pieces) }),
      });
      const payload = (await res.json()) as { status?: McpServerStatus; error?: string };
      if (!res.ok) throw new Error(payload.error || 'Failed to sync workspace.');
      if (payload.status) setMcpStatus(payload.status);
      void fetchAllControlPlane();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Failed to sync workspace to MCP.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePullFromMcp = async (workspaceIdToPull = activeWorkspaceId) => {
    setBusyAction('pull');
    setMcpError(null);
    try {
      const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceIdToPull)}`, {
        headers: authHeaders(),
      });
      const data = (await res.json()) as { files?: SolverFile[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to read workspace.');
      if (Array.isArray(data.files) && data.files.length > 0) {
        onPullFilesFromMcp(data.files);
      } else {
        setMcpError(`Workspace "${workspaceIdToPull}" currently has no files.`);
      }
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Failed to pull files from workspace.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRotateToken = async () => {
    setBusyAction('rotate');
    setMcpError(null);
    try {
      const res = await fetch('/api/mcp/token/rotate', {
        method: 'POST',
        headers: authHeaders(),
      });
      const updated = (await res.json()) as McpServerStatus & { error?: string };
      if (!res.ok) throw new Error(updated.error || 'Could not rotate admin token.');
      setMcpStatus(updated);
      if (updated.token) {
        onChangeAdminToken(updated.token);
      }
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
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${adminToken}`,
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
      void fetchAllControlPlane();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'MCP handshake test failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newWorkspaceName.trim();
    if (!cleanName) return;
    setBusyAction('create-ws');
    setMcpError(null);
    try {
      const res = await fetch('/api/workspaces', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          name: cleanName,
          files: seedWorkspaceWithCurrent ? piecesToFiles(pieces) : [],
        }),
      });
      const data = (await res.json()) as { workspace?: WorkspaceSummary; error?: string };
      if (!res.ok || !data.workspace) {
        throw new Error(data.error || 'Could not create workspace.');
      }
      setNewWorkspaceName('');
      onChangeActiveWorkspaceId(data.workspace.id);
      await fetchAllControlPlane();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Workspace creation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareWorkspaceId || !shareAgentId) return;
    setBusyAction('share-ws');
    setMcpError(null);
    try {
      const res = await fetch(
        `/api/workspaces/${encodeURIComponent(shareWorkspaceId)}/share`,
        {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify({ agentId: shareAgentId, permission: sharePermission }),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not update workspace share.');
      await fetchAllControlPlane();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Workspace share update failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const toggleNewAgentScope = (scope: AgentScope) => {
    setNewAgentScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newAgentName.trim();
    if (!cleanName) return;
    setBusyAction('create-agent');
    setMcpError(null);
    try {
      const res = await fetch('/api/mcp/agents', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          name: cleanName,
          scopes: newAgentScopes.length > 0 ? newAgentScopes : ['read', 'write', 'execute'],
        }),
      });
      const data = (await res.json()) as {
        agent?: AgentCredentialSummary;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.agent || !data.token) {
        throw new Error(data.error || 'Could not issue agent credential.');
      }
      setNewlyIssuedAgent({ agent: data.agent, token: data.token });
      setNewAgentName('');
      await fetchAllControlPlane();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Failed to issue agent credential.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeAgent = async (agentId: string) => {
    setBusyAction(`revoke-${agentId}`);
    setMcpError(null);
    try {
      const res = await fetch(`/api/mcp/agents/${encodeURIComponent(agentId)}/revoke`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not revoke agent credential.');
      await fetchAllControlPlane();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Failed to revoke agent.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunMultiAgentVerification = async () => {
    setBusyAction('verify-multi');
    setMcpError(null);
    try {
      const res = await fetch('/api/mcp/verify-multi-agent', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = (await res.json()) as MultiAgentVerificationReport & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Multi-agent verification failed.');
      setVerificationReport(data);
      await fetchAllControlPlane();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Multi-agent verification failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const buildClientConfigSnippet = (label: string, token: string) =>
    JSON.stringify(
      {
        mcpServers: {
          [label]: {
            transport: 'streamable-http',
            url: endpointUrl,
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        },
      },
      null,
      2
    );

  const clientConfigSnippet = buildClientConfigSnippet(
    'automind-autoassembler',
    newlyIssuedAgent?.token || adminToken || '<agent-bearer-token>'
  );

  const setRuntimeMode = (runtimeMode: EngineRuntimeMode) => {
    onChangeSettings({ ...settings, runtimeMode });
  };

  const nonAdminAgents = agents.filter((a) => !a.isAdminPrincipal && !a.revoked);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Settings &amp; Multi-Agent MCP Server
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Switch between Headless (Zero LLM) and LLM modes, manage isolated persistent workspaces, issue revocable agent credentials for ChatGPT or AutoMind, and verify concurrent MCP access.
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
              Choose whether Chat, Translator, and the Assignment Engine run deterministically without any LLM or use the server-side Gemini model.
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
              Runs 100% deterministically with zero external LLM calls. Uses native composable repair primitives, local chat commands, glossary translator, isolated sandbox compilation, and the 8-test Acceptance Proof Suite.
            </p>
          </div>
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-900">
              With LLM Mode (Gemini Assistant)
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Enables open natural-language conversation in Chat, rich translation, and open-ended synthesis in the Assignment Engine while keeping all real compilation, testing, and verified shared learning active.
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
            <span>Auto-sync Studio files to active workspace</span>
          </label>
        </div>
      </section>

      {/* Manual Admin Unlock Gate (only shown when MCP_ADMIN_TOKEN env var is set on server) */}
      {requiresManualAdminToken && !adminToken && (
        <section className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-amber-900">
            <Lock className="h-4 w-4 shrink-0" />
            <h2 className="text-sm font-semibold">Admin Token Required</h2>
          </div>
          <p className="text-xs text-amber-800">
            This server has a custom <code className="font-mono">MCP_ADMIN_TOKEN</code> configured. Enter it below to unlock workspace and agent administration for this browser session (kept strictly in memory).
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualTokenDraft.trim()) {
                onChangeAdminToken(manualTokenDraft.trim());
                setManualTokenDraft('');
              }
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <input
              type="password"
              value={manualTokenDraft}
              onChange={(e) => setManualTokenDraft(e.target.value)}
              placeholder="Paste MCP_ADMIN_TOKEN..."
              className="flex-1 min-h-[44px] rounded-md border border-amber-300 bg-white px-3 py-2 font-mono text-base sm:text-xs text-slate-900"
            />
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Unlock Control Plane
            </button>
          </form>
        </section>
      )}

      {/* SECTION 2: STANDARDS-COMPLIANT MCP STREAMABLE HTTP SERVER */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-slate-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Built-in MCP Server (Streamable HTTP · Official SDK)
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Standards-compliant MCP Streamable HTTP endpoint supporting concurrent multi-agent sessions with isolated workspaces, per-agent Bearer credentials, and sandboxed execution without host secrets.
            </p>
          </div>

          <button
            type="button"
            disabled={loadingStatus || !adminToken || busyAction === 'toggle'}
            onClick={handleToggleMcp}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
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
                <span>Transport: Streamable HTTP</span>
                <span aria-hidden="true">·</span>
                <span>Protocol {mcpStatus.protocolVersion}</span>
                <span aria-hidden="true">·</span>
                <span>{mcpStatus.activeSessions} active sessions</span>
                <span aria-hidden="true">·</span>
                <span>{mcpStatus.workspaceCount} workspaces</span>
                <span aria-hidden="true">·</span>
                <span>{mcpStatus.activeAgentCount} active agents</span>
                <span aria-hidden="true">·</span>
                <span>{mcpStatus.totalCalls} RPC calls</span>
              </div>

              {/* Endpoint URL & Admin Bearer Token */}
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    MCP Streamable HTTP Endpoint URL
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
                    Studio Admin Bearer Token (Protected Control Plane)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type={showToken ? 'text' : 'password'}
                      readOnly
                      value={adminToken}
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
                      onClick={() => handleCopy('token', adminToken)}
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
                      title="Generate a new admin token"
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
                  Sync Studio to {activeWorkspaceId} ({pieces.length} files)
                </button>

                <button
                  type="button"
                  disabled={busyAction === 'pull'}
                  onClick={() => handlePullFromMcp(activeWorkspaceId)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Pull {activeWorkspaceId} to Studio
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

                <button
                  type="button"
                  onClick={() => void fetchAllControlPlane()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </button>
              </div>

              {testResult && (
                <div className="rounded-md border border-slate-200 bg-slate-950 text-slate-100 overflow-hidden">
                  <div className="border-b border-slate-800 px-3 py-1.5 font-mono text-[11px] text-slate-300">
                    Live Streamable HTTP Response (POST /api/mcp · tools/list)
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
                    Client Configuration JSON (Streamable HTTP · ChatGPT / AutoMind / MCP Clients)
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

      {/* SECTION 3: INDEPENDENT PERSISTENT WORKSPACES & EXPLICIT SHARING */}
      {adminToken && (
        <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-slate-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Independent Persistent Workspaces ({workspaces.length})
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                Each workspace has its own disk-backed state, write lock, revision counter, and assignment jobs. Agents cannot touch workspaces they do not own unless explicitly shared.
              </p>
            </div>
          </div>

          {/* Create Workspace Form */}
          <form
            onSubmit={handleCreateWorkspace}
            className="flex flex-col gap-2.5 sm:flex-row sm:items-center pt-2 border-t border-slate-100"
          >
            <input
              type="text"
              value={newWorkspaceName}
              onChange={(e) => setNewWorkspaceName(e.target.value)}
              placeholder="New workspace name (e.g. ChatGPT Feature Branch)"
              className="flex-1 min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-xs text-slate-900"
            />
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 whitespace-nowrap">
              <input
                type="checkbox"
                checked={seedWorkspaceWithCurrent}
                onChange={(e) => setSeedWorkspaceWithCurrent(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              Seed with Studio files
            </label>
            <button
              type="submit"
              disabled={!newWorkspaceName.trim() || busyAction === 'create-ws'}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Create Workspace
            </button>
          </form>

          {/* Workspaces List */}
          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {workspaces.map((ws) => {
              const isSelected = ws.id === activeWorkspaceId;
              return (
                <div
                  key={ws.id}
                  className="py-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {ws.name}
                      </span>
                      <span className="font-mono text-xs text-slate-500">{ws.id}</span>
                      {isSelected && (
                        <span className="font-mono text-xs font-semibold text-blue-700">
                          · Active in Studio
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-xs text-slate-500 tabular-nums">
                      <span>rev {ws.revision}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {ws.fileCount} {ws.fileCount === 1 ? 'file' : 'files'} ({formatBytes(ws.totalBytes)})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>owner {ws.ownerAgentId}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        jobs {ws.recentJobCount} ({ws.activeJobsCount} running)
                      </span>
                      {ws.sharedWith.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-teal-700">
                            shared with {ws.sharedWith.map((s) => `${s.agentId}:${s.permission}`).join(', ')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onChangeActiveWorkspaceId(ws.id)}
                      className={`inline-flex min-h-[38px] items-center rounded-md border px-3 py-1.5 text-xs font-medium ${
                        isSelected
                          ? 'border-blue-700 bg-blue-50 text-blue-800'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {isSelected ? 'Selected' : 'Select'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePullFromMcp(ws.id)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Pull
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Explicit Workspace Sharing Form */}
          {nonAdminAgents.length > 0 && workspaces.length > 0 && (
            <form
              onSubmit={handleShareWorkspace}
              className="grid grid-cols-1 gap-2 sm:grid-cols-4 pt-3 border-t border-slate-100"
            >
              <select
                value={shareWorkspaceId}
                onChange={(e) => setShareWorkspaceId(e.target.value)}
                className="min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-base sm:text-xs text-slate-900"
              >
                <option value="">Select workspace to share...</option>
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name} ({ws.id})
                  </option>
                ))}
              </select>

              <select
                value={shareAgentId}
                onChange={(e) => setShareAgentId(e.target.value)}
                className="min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-base sm:text-xs text-slate-900"
              >
                <option value="">Select authorized agent...</option>
                {nonAdminAgents.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.name} ({ag.id})
                  </option>
                ))}
              </select>

              <select
                value={sharePermission}
                onChange={(e) =>
                  setSharePermission(e.target.value as 'read' | 'write' | 'revoke')
                }
                className="min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-base sm:text-xs text-slate-900"
              >
                <option value="read">Grant read access</option>
                <option value="write">Grant read + write access</option>
                <option value="revoke">Revoke share</option>
              </select>

              <button
                type="submit"
                disabled={!shareWorkspaceId || !shareAgentId || busyAction === 'share-ws'}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Share2 className="h-3.5 w-3.5" />
                Update Share
              </button>
            </form>
          )}
        </section>
      )}

      {/* SECTION 4: REVOCABLE PER-AGENT CREDENTIALS & PERMISSIONS */}
      {adminToken && (
        <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Revocable Agent Credentials &amp; Permissions
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              Issue separate Bearer tokens for ChatGPT, AutoMind, or other agents with scoped permissions. Revoking an agent immediately blocks its MCP and REST requests with HTTP 401.
            </p>
          </div>

          <form
            onSubmit={handleCreateAgent}
            className="space-y-3 pt-2 border-t border-slate-100"
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={newAgentName}
                onChange={(e) => setNewAgentName(e.target.value)}
                placeholder="Agent label (e.g. ChatGPT, AutoMind-Worker, CI-Verifier)"
                className="flex-1 min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-xs text-slate-900"
              />
              <button
                type="submit"
                disabled={!newAgentName.trim() || busyAction === 'create-agent'}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Issue Agent Credential
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
              <span className="font-medium text-slate-600">Permissions:</span>
              {ALL_SCOPES.map((sc) => (
                <label key={sc.id} className="inline-flex items-center gap-1.5 font-mono">
                  <input
                    type="checkbox"
                    checked={newAgentScopes.includes(sc.id)}
                    onChange={() => toggleNewAgentScope(sc.id)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  {sc.label}
                </label>
              ))}
            </div>
          </form>

          {newlyIssuedAgent && (
            <div className="rounded-md border border-teal-200 bg-teal-50/70 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-teal-900">
                  One-time Bearer token issued for {newlyIssuedAgent.agent.name} ({newlyIssuedAgent.agent.id})
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('new-agent-token', newlyIssuedAgent.token)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded border border-teal-300 bg-white px-2.5 py-1 text-xs font-medium text-teal-900 hover:bg-teal-50"
                >
                  {copiedField === 'new-agent-token' ? (
                    <Check className="h-3.5 w-3.5 text-teal-700" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedField === 'new-agent-token' ? 'Copied Token' : 'Copy Token'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded border border-teal-200 bg-white px-3 py-2 font-mono text-xs text-slate-900">
                {newlyIssuedAgent.token}
              </pre>
              <p className="text-xs text-teal-800">
                Store this token in your external MCP client now; only its SHA-256 hash is persisted on disk.
              </p>
            </div>
          )}

          {/* Agents Table/List */}
          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {agents.map((ag) => (
              <div
                key={ag.id}
                className="py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-slate-900">{ag.name}</span>
                    <span className="font-mono text-xs text-slate-500">{ag.id}</span>
                    <span
                      className={`font-mono text-xs font-semibold ${
                        ag.revoked ? 'text-red-700' : 'text-teal-700'
                      }`}
                    >
                      · {ag.revoked ? 'Revoked' : 'Active'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-xs text-slate-500">
                    <span>prefix {ag.tokenPrefix}...</span>
                    <span aria-hidden="true">·</span>
                    <span>scopes: {ag.scopes.join(', ')}</span>
                    {ag.lastUsedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>last used {new Date(ag.lastUsedAt).toLocaleTimeString()}</span>
                      </>
                    )}
                  </div>
                </div>

                {!ag.isAdminPrincipal && !ag.revoked && (
                  <button
                    type="button"
                    disabled={busyAction === `revoke-${ag.id}`}
                    onClick={() => void handleRevokeAgent(ag.id)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 shrink-0"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* SECTION 5: SHARED VERIFIED LEARNING & LIVE CONCURRENT MULTI-AGENT VERIFICATION */}
      {adminToken && (
        <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-slate-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Live Concurrent Multi-Agent Verification
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                Connects two independent official MCP SDK Streamable HTTP clients simultaneously (ChatGPT &amp; AutoMind), loads separate projects, executes concurrent assignments, tests conflicting writes, unauthorized/revoked access, shared verified learning, and disk recovery.
              </p>
            </div>

            <button
              type="button"
              disabled={busyAction === 'verify-multi'}
              onClick={() => void handleRunMultiAgentVerification()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {busyAction === 'verify-multi' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Run Live 2-Client Verification
            </button>
          </div>

          {verificationReport && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
                <span
                  className={
                    verificationReport.passedCount === verificationReport.totalCount
                      ? 'font-semibold text-teal-700'
                      : 'font-semibold text-red-700'
                  }
                >
                  Result: {verificationReport.passedCount}/{verificationReport.totalCount} PASS
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-600">
                  {verificationReport.totalDurationMs} ms
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-500">{verificationReport.serverUrl}</span>
              </div>

              <div className="divide-y divide-slate-100 border-t border-slate-100">
                {verificationReport.checks.map((chk) => (
                  <div key={chk.id} className="py-2.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-slate-900">
                        {chk.passed ? (
                          <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                        ) : (
                          <XCircle className="h-4 w-4 text-red-600 shrink-0" />
                        )}
                        <span>{chk.name}</span>
                      </div>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {chk.passed ? 'PASS' : 'FAIL'} · {chk.durationMs} ms
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 pl-6 leading-relaxed">{chk.evidence}</p>
                    {chk.details && Object.keys(chk.details).length > 0 && (
                      <details className="pl-6">
                        <summary className="cursor-pointer font-mono text-[11px] text-slate-500 hover:text-slate-700">
                          View verification receipt JSON
                        </summary>
                        <pre className="mt-1.5 overflow-x-auto rounded border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-700">
                          {JSON.stringify(chk.details, null, 2)}
                        </pre>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Shared Verified Learning Library */}
          <div className="space-y-2 pt-3 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <Brain className="h-4 w-4 text-slate-700" />
              <h3 className="text-xs font-semibold text-slate-900">
                Shared Verified Learned Solutions ({sharedLearned.length})
              </h3>
            </div>
            {sharedLearned.length === 0 ? (
              <p className="text-xs text-slate-500">
                No verified solutions promoted yet. Only repairs backed by real passing compiler/test receipts are stored here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border-t border-slate-100">
                {sharedLearned.slice(0, 12).map((sol) => (
                  <div key={sol.id} className="py-2 space-y-0.5 text-xs">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-semibold text-slate-900">{sol.title}</span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        reused {sol.timesReused}x · {sol.provenance.agentName} ({sol.provenance.workspaceId})
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      run {sol.provenance.runId} · {sol.provenance.commandLabel}
                      {typeof sol.provenance.testsPassed === 'number'
                        ? ` · ${sol.provenance.testsPassed}/${sol.provenance.testsTotal ?? sol.provenance.testsPassed} tests`
                        : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* SECTION 6: SELF-HOSTING & PORTABLE DEPLOYMENT */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-slate-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Self-Hosting &amp; Portable Deployment
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              Run AutoMind Studio on your own Linux server, Docker host, Raspberry Pi, or laptop with zero mandatory cloud accounts or LLM API keys.
            </p>
          </div>
        </div>

        {selfHostInfo && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-slate-100 font-mono text-xs text-slate-600 tabular-nums">
            <span>Runtime: Node {selfHostInfo.nodeVersion} ({selfHostInfo.platform}/{selfHostInfo.arch})</span>
            <span aria-hidden="true">·</span>
            <span>Mode: {selfHostInfo.mode}</span>
            <span aria-hidden="true">·</span>
            <span>Data: {selfHostInfo.dataDir}</span>
            <span aria-hidden="true">·</span>
            <span>Admin Token Lock: {selfHostInfo.fixedAdminTokenConfigured ? 'Env Fixed' : 'Session Auto'}</span>
            <span aria-hidden="true">·</span>
            <span>Optional LLM: {selfHostInfo.llmConfigured ? 'Configured' : 'Headless Only'}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t border-slate-100">
          <label className="space-y-1 text-xs">
            <span className="block font-medium text-slate-700">Self-Hosted Domain (for Caddy HTTPS config)</span>
            <input
              type="text"
              value={selfHostDomain}
              onChange={(e) => setSelfHostDomain(e.target.value)}
              placeholder="automind.yourdomain.com"
              className="w-full min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-base sm:text-xs text-slate-900"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="block font-medium text-slate-700">Host Port</span>
            <input
              type="text"
              value={selfHostPort}
              onChange={(e) => setSelfHostPort(e.target.value.replace(/[^0-9]/g, '').slice(0, 5) || '3000')}
              placeholder="3000"
              className="w-full min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-base sm:text-xs text-slate-900"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction === 'export-selfhost'}
            onClick={async () => {
              setBusyAction('export-selfhost');
              setMcpError(null);
              try {
                const domain = selfHostDomain.trim() || 'automind.yourdomain.com';
                const port = selfHostPort.trim() || '3000';
                const zip = new JSZip();

                zip.file(
                  '.env.example',
                  [
                    `PORT=${port}`,
                    'HOST=0.0.0.0',
                    'NODE_ENV=production',
                    'AUTOMIND_DATA_DIR=/data',
                    'TRUST_PROXY=1',
                    'MCP_ENABLED=true',
                    'MCP_ADMIN_TOKEN=',
                    'GEMINI_API_KEY=',
                    `APP_URL=https://${domain}`,
                    'CORS_ALLOWED_ORIGINS=',
                    'VITE_DISABLE_GOOGLE_DRIVE=false',
                    '',
                  ].join('\n')
                );

                zip.file(
                  'docker-compose.yml',
                  [
                    'services:',
                    '  automind:',
                    '    build:',
                    '      context: .',
                    '      dockerfile: Dockerfile',
                    '    container_name: automind-autoassembler',
                    '    restart: unless-stopped',
                    '    ports:',
                    `      - "\${PORT:-${port}}:3000"`,
                    '    environment:',
                    '      NODE_ENV: production',
                    '      HOST: "0.0.0.0"',
                    '      PORT: "3000"',
                    '      AUTOMIND_DATA_DIR: /data',
                    '      TRUST_PROXY: "${TRUST_PROXY:-1}"',
                    '      MCP_ENABLED: "${MCP_ENABLED:-true}"',
                    '      MCP_ADMIN_TOKEN: "${MCP_ADMIN_TOKEN:-}"',
                    '      GEMINI_API_KEY: "${GEMINI_API_KEY:-}"',
                    '      CORS_ALLOWED_ORIGINS: "${CORS_ALLOWED_ORIGINS:-}"',
                    `      APP_URL: "\${APP_URL:-https://${domain}}"`,
                    '    volumes:',
                    '      - automind_data:/data',
                    '    security_opt:',
                    '      - no-new-privileges:true',
                    '',
                    'volumes:',
                    '  automind_data:',
                    '',
                  ].join('\n')
                );

                zip.file(
                  'deploy/Caddyfile',
                  [
                    `${domain} {`,
                    '    encode zstd gzip',
                    `    reverse_proxy 127.0.0.1:${port} {`,
                    '        flush_interval -1',
                    '        header_up Host {host}',
                    '        header_up X-Forwarded-Host {host}',
                    '        header_up X-Forwarded-Proto {scheme}',
                    '    }',
                    '}',
                    '',
                  ].join('\n')
                );

                zip.file(
                  'README-SELF-HOST.txt',
                  [
                    'AutoMind Studio / Autoassembler — Self-Host Quickstart',
                    '',
                    '1. Docker Compose (recommended):',
                    '   cp .env.example .env',
                    '   # Set a strong MCP_ADMIN_TOKEN inside .env',
                    '   docker compose up -d --build',
                    '',
                    '2. Bare-Metal Linux / macOS (Node.js 22+):',
                    '   chmod +x self-host.sh && ./self-host.sh',
                    '',
                    `3. Automatic HTTPS: Copy deploy/Caddyfile to /etc/caddy/Caddyfile for https://${domain}`,
                    `4. MCP Streamable HTTP endpoint: https://${domain}/api/mcp`,
                    '',
                  ].join('\n')
                );

                const blob = await zip.generateAsync({ type: 'blob' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `automind-selfhost-kit-${domain.replace(/[^a-zA-Z0-9.-]/g, '_')}.zip`;
                a.click();
                URL.revokeObjectURL(url);
              } catch (err) {
                setMcpError(err instanceof Error ? err.message : 'Failed to build self-host bundle.');
              } finally {
                setBusyAction(null);
              }
            }}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Package className="h-3.5 w-3.5" />
            Download Self-Host Config Kit (.zip)
          </button>

          {adminToken && (
            <button
              type="button"
              disabled={busyAction === 'backup'}
              onClick={async () => {
                setBusyAction('backup');
                setMcpError(null);
                try {
                  const res = await fetch('/api/system/backup', { headers: authHeaders() });
                  if (!res.ok) throw new Error('Could not export server backup.');
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `automind-selfhost-backup-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                } catch (err) {
                  setMcpError(err instanceof Error ? err.message : 'Backup download failed.');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Download Server Data Backup (.json)
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 pt-2 border-t border-slate-100">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">Docker Compose (1-Command)</span>
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    'docker-cmd',
                    `cp .env.example .env && docker compose up -d --build`
                  )
                }
                className="inline-flex min-h-[32px] items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
              >
                {copiedField === 'docker-cmd' ? (
                  <Check className="h-3.5 w-3.5 text-teal-700" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedField === 'docker-cmd' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
              {`cp .env.example .env\n# Set MCP_ADMIN_TOKEN in .env\ndocker compose up -d --build`}
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">Bare-Metal Linux / macOS (Node 22+)</span>
              <button
                type="button"
                onClick={() => handleCopy('bare-cmd', `chmod +x self-host.sh && ./self-host.sh`)}
                className="inline-flex min-h-[32px] items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
              >
                {copiedField === 'bare-cmd' ? (
                  <Check className="h-3.5 w-3.5 text-teal-700" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedField === 'bare-cmd' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
              {`chmod +x self-host.sh\n./self-host.sh`}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
};
