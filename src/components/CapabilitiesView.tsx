import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  History,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type {
  ExecutionBoundaryReport,
  MeshPiece,
  SelfBuildReport,
  SelfBuildVersionRecord,
  SolverFile,
  StoredPrimitiveRecord,
  WorkspaceRequirementsState,
} from '../types/automind';

interface CapabilitiesViewProps {
  activeWorkspaceId: string;
  adminToken: string;
  pieces: MeshPiece[];
  onGoToSettings: () => void;
}

interface PrimitivesPayload {
  builtinCount: number;
  discoveredCount: number;
  composedCount: number;
  builtins: Array<{
    id: string;
    name: string;
    kind: 'builtin';
    level: number;
    tags: string[];
    description: string;
  }>;
  discovered: StoredPrimitiveRecord[];
  composed: StoredPrimitiveRecord[];
}

export function CapabilitiesView({
  activeWorkspaceId,
  adminToken,
  pieces,
  onGoToSettings,
}: CapabilitiesViewProps) {
  const [activeTab, setActiveTab] = useState<'primitives' | 'requirements' | 'selfbuild' | 'boundary'>(
    'primitives'
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 1. Primitive Composer state
  const [primitivesData, setPrimitivesData] = useState<PrimitivesPayload | null>(null);
  const [selectedComposeIds, setSelectedComposeIds] = useState<Set<string>>(new Set());
  const [composeName, setComposeName] = useState('');
  const [composing, setComposing] = useState(false);

  // 2. Requirements Interpreter state
  const [reqInput, setReqInput] = useState(
    'Build an application that can ingest, analyze, organize and mount applications cleanly.'
  );
  const [reqState, setReqState] = useState<WorkspaceRequirementsState | null>(null);
  const [verifyingReqs, setVerifyingReqs] = useState(false);

  // 3. Genuine Self-Build state
  const [selfBuildLabel, setSelfBuildLabel] = useState('Verified Studio Release');
  const [runFullBundle, setRunFullBundle] = useState(true);
  const [buildingSelf, setBuildingSelf] = useState(false);
  const [selfBuildReport, setSelfBuildReport] = useState<SelfBuildReport | null>(null);
  const [versions, setVersions] = useState<SelfBuildVersionRecord[]>([]);
  const [activeVersionId, setActiveVersionId] = useState<string | null>(null);

  // 4. Linux Boundary Proof state
  const [checkingBoundary, setCheckingBoundary] = useState(false);
  const [boundaryReport, setBoundaryReport] = useState<ExecutionBoundaryReport | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminToken) h.Authorization = `Bearer ${adminToken}`;
    return h;
  }, [adminToken]);

  const loadAll = useCallback(async () => {
    try {
      const primRes = await fetch('/api/primitives');
      if (primRes.ok) {
        setPrimitivesData((await primRes.json()) as PrimitivesPayload);
      }
      if (adminToken) {
        const [reqRes, verRes] = await Promise.all([
          fetch(`/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/requirements`, {
            headers: authHeaders(),
          }),
          fetch('/api/system/self-build/versions', { headers: authHeaders() }),
        ]);
        if (reqRes.ok) {
          const d = (await reqRes.json()) as { state: WorkspaceRequirementsState | null };
          setReqState(d.state);
        }
        if (verRes.ok) {
          const d = (await verRes.json()) as {
            activeVersionId: string | null;
            versions: SelfBuildVersionRecord[];
          };
          setActiveVersionId(d.activeVersionId);
          setVersions(d.versions || []);
        }
      }
    } catch {
      // non-fatal initial load
    }
  }, [activeWorkspaceId, adminToken, authHeaders]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleComposeId = (id: string) => {
    setSelectedComposeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleComposePrimitives = async () => {
    if (selectedComposeIds.size < 2) {
      setError('Select at least 2 primitives to compose into a distinct reusable capability.');
      return;
    }
    if (!adminToken) {
      setError('Workspace access token is needed. Open Settings & MCP to authenticate.');
      return;
    }
    setComposing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/primitives/compose', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          constituentIds: Array.from(selectedComposeIds),
          customName: composeName.trim() || undefined,
          workspaceId: activeWorkspaceId,
        }),
      });
      const data = (await res.json()) as { primitive?: StoredPrimitiveRecord; error?: string };
      if (!res.ok || !data.primitive) throw new Error(data.error || 'Composition failed.');
      setSelectedComposeIds(new Set());
      setComposeName('');
      setNotice(`Registered distinct composed capability: ${data.primitive.name} (${data.primitive.id})`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Composition failed.');
    } finally {
      setComposing(false);
    }
  };

  const handleInterpretAndVerifyReqs = async () => {
    if (!adminToken) {
      setError('Workspace access token is needed. Open Settings & MCP.');
      return;
    }
    setVerifyingReqs(true);
    setError(null);
    setNotice(null);
    try {
      const filesOverride: SolverFile[] = pieces.map((p) => ({
        path: p.normalizedPath || p.name,
        content: p.content,
      }));
      const res = await fetch(
        `/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/requirements/verify`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            request: reqInput.trim() || undefined,
            filesOverride,
          }),
        }
      );
      const data = (await res.json()) as { state?: WorkspaceRequirementsState; error?: string };
      if (!res.ok || !data.state) throw new Error(data.error || 'Requirements verification failed.');
      setReqState(data.state);
      setNotice(
        `Verified ${data.state.verifiedCount}/${data.state.totalCount} individual requirements (${data.state.regressedCount} regressions detected).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Requirements verification failed.');
    } finally {
      setVerifyingReqs(false);
    }
  };

  const handleRunSelfBuild = async () => {
    if (!adminToken) {
      setError('Admin token is required for genuine Self-Build. Open Settings & MCP.');
      return;
    }
    setBuildingSelf(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/system/self-build', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          label: selfBuildLabel.trim() || 'Isolated Self-Build',
          runFullBundleBuild: runFullBundle,
        }),
      });
      const data = (await res.json()) as SelfBuildReport & { error?: string };
      if (!res.ok || !data.version) throw new Error(data.error || 'Self-build failed.');
      setSelfBuildReport(data);
      setNotice(
        data.ok
          ? `Genuine Self-Build PASSED and registered version ${data.version.versionId} (${data.version.sourceFileCount} files, hash ${data.version.contentHash}).`
          : `Self-Build finished with failures — live runtime was NOT modified.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Self-build failed.');
    } finally {
      setBuildingSelf(false);
    }
  };

  const handleRollback = async (versionId: string) => {
    if (!adminToken) return;
    setError(null);
    try {
      const res = await fetch('/api/system/self-build/rollback', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ versionId }),
      });
      const data = (await res.json()) as { activeVersionId?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Rollback failed.');
      setNotice(`Rolled back active registered self-build version to ${data.activeVersionId}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed.');
    }
  };

  const handleRunBoundaryCheck = async () => {
    setCheckingBoundary(true);
    setError(null);
    try {
      const res = await fetch('/api/system/boundary-check', { method: 'POST' });
      const data = (await res.json()) as ExecutionBoundaryReport & { error?: string };
      if (!res.ok || !data.checks) throw new Error(data.error || 'Boundary verification failed.');
      setBoundaryReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Boundary verification failed.');
    } finally {
      setCheckingBoundary(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="text-xs font-mono uppercase tracking-wide text-slate-500">
            NATIVE INTELLIGENCE &amp; TRUSTWORTHY VERIFICATION
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Core Capabilities &amp; Self-Build
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Discover and compose native zero-LLM primitives, verify individual functional
            requirements with regression preservation, run genuine full-codebase self-builds with
            rollback, and prove hardened Linux execution boundaries.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh State
        </button>
      </div>

      {!adminToken && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <span>
            Connect your Studio admin token in Settings &amp; MCP to run protected Requirements
            verification and Genuine Self-Build actions.
          </span>
          <button
            type="button"
            onClick={onGoToSettings}
            className="rounded border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 shrink-0"
          >
            Open Settings
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2.5 rounded-md border border-teal-200 bg-teal-50 px-4 py-3 text-xs font-medium text-teal-900">
          <CheckCircle2 className="h-4 w-4 text-teal-700 mt-0.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap border-b border-slate-200 gap-1">
        {[
          { id: 'primitives' as const, label: 'Primitive Composer', icon: Wrench },
          { id: 'requirements' as const, label: 'Requirements Interpreter', icon: Layers },
          { id: 'selfbuild' as const, label: 'Genuine Self-Build', icon: Cpu },
          { id: 'boundary' as const, label: 'Linux Execution Boundary', icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[44px] items-center gap-2 border-b-2 px-4 text-sm font-semibold transition-colors ${
                active
                  ? 'border-blue-700 text-blue-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PRIMITIVE DISCOVERY & COMPOSER */}
      {activeTab === 'primitives' && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-mono text-slate-500">BUILT-IN PRIMITIVES</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900">
                {primitivesData?.builtinCount ?? 11}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-mono text-slate-500">DISCOVERED NATIVELY</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-teal-700">
                {primitivesData?.discoveredCount ?? 0}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-mono text-slate-500">COMPOSED CAPABILITIES</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-blue-700">
                {primitivesData?.composedCount ?? 0}
              </div>
            </div>
          </div>

          {/* Compose Bar */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Compose Reusable Capability ({selectedComposeIds.size} selected)
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                type="text"
                value={composeName}
                onChange={(e) => setComposeName(e.target.value)}
                placeholder="Optional capability name (e.g. Full TypeScript + JSON Auto-Healer)"
                className="min-h-[40px] flex-1 rounded-md border border-slate-300 px-3 text-sm text-slate-900"
              />
              <button
                type="button"
                onClick={handleComposePrimitives}
                disabled={composing || selectedComposeIds.size < 2}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-40"
              >
                {composing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Compose &amp; Retain
              </button>
            </div>
          </div>

          {/* Composed Capabilities (Explicitly Distinguished) */}
          {primitivesData && primitivesData.composed.length > 0 && (
            <div className="rounded-lg border border-blue-200 bg-white p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-blue-800">
                Retained Composed Capabilities (Distinct from Constituents)
              </div>
              <div className="divide-y divide-slate-100">
                {primitivesData.composed.map((c) => (
                  <div key={c.id} className="py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{c.name}</span>
                      <span className="font-mono text-xs text-blue-700 tabular-nums">
                        {c.id} · verified {c.provenance.verifiedCount}x
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{c.description}</p>
                    <div className="font-mono text-[11px] text-slate-500">
                      Constituents: {c.constituentIds.join(' -> ')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Discovered Primitives */}
          {primitivesData && primitivesData.discovered.length > 0 && (
            <div className="rounded-lg border border-teal-200 bg-white p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-teal-800">
                Natively Discovered Primitives (Zero-LLM Synthesized &amp; Sandbox Verified)
              </div>
              <div className="divide-y divide-slate-100">
                {primitivesData.discovered.map((d) => (
                  <label key={d.id} className="flex items-start gap-3 py-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedComposeIds.has(d.id)}
                      onChange={() => toggleComposeId(d.id)}
                      className="mt-1 h-4 w-4 rounded border-slate-300"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{d.name}</span>
                        <span className="font-mono text-xs text-teal-700 tabular-nums">
                          {d.id} · verified {d.provenance.verifiedCount}x
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{d.description}</p>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Built-in Primitives */}
          {primitivesData && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Built-In Atomic Primitives (Select 2+ to Compose)
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {primitivesData.builtins.map((b) => (
                  <label
                    key={b.id}
                    className="flex items-start gap-2.5 rounded border border-slate-200 p-3 hover:bg-slate-50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedComposeIds.has(b.id)}
                      onChange={() => toggleComposeId(b.id)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900">{b.name}</div>
                      <div className="font-mono text-[11px] text-slate-400">{b.id}</div>
                      <p className="mt-0.5 text-xs text-slate-600">{b.description}</p>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: REQUIREMENTS INTERPRETER & REGRESSION PRESERVATION */}
      {activeTab === 'requirements' && (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Functional Request (Preserves Previously Accepted Requirements Across Edits)
            </div>
            <textarea
              rows={3}
              value={reqInput}
              onChange={(e) => setReqInput(e.target.value)}
              placeholder="e.g. Build a system that can ingest, analyze, organize and mount applications..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500">
                Checking against {pieces.length} active workspace file(s) in isolated sandbox.
              </span>
              <button
                type="button"
                onClick={handleInterpretAndVerifyReqs}
                disabled={verifyingReqs}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {verifyingReqs ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Interpret &amp; Verify Individually
              </button>
            </div>
          </div>

          {reqState && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="text-sm font-semibold text-slate-900">
                  Requirements Contract v{reqState.version} · {reqState.verifiedCount}/
                  {reqState.totalCount} Verified
                </div>
                <span
                  className={`font-mono text-xs font-semibold ${
                    reqState.allVerified
                      ? 'text-teal-700'
                      : reqState.regressedCount > 0
                      ? 'text-red-700'
                      : 'text-amber-700'
                  }`}
                >
                  {reqState.allVerified
                    ? 'ALL REQUIREMENTS VERIFIED'
                    : reqState.regressedCount > 0
                    ? `${reqState.regressedCount} REGRESSION(S)`
                    : 'INCOMPLETE'}
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {reqState.requirements.map((r) => (
                  <div key={r.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        <span className="font-mono uppercase text-xs text-blue-700 mr-2">
                          [{r.verb}]
                        </span>
                        {r.capability}
                      </span>
                      <span
                        className={`font-mono text-xs font-semibold uppercase ${
                          r.status === 'verified'
                            ? 'text-teal-700'
                            : r.status === 'regressed'
                            ? 'text-red-700'
                            : r.status === 'failed'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {r.status}
                        {r.previouslyAccepted ? ' · preserved' : ''}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{r.evidence}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: GENUINE SELF-BUILD & ROLLBACK */}
      {activeTab === 'selfbuild' && (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Full Isolated Autoassembler Self-Build (Never Mutates Live Files Before Passing)
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                type="text"
                value={selfBuildLabel}
                onChange={(e) => setSelfBuildLabel(e.target.value)}
                placeholder="Build release label..."
                className="min-h-[40px] flex-1 rounded-md border border-slate-300 px-3 text-sm text-slate-900"
              />
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={runFullBundle}
                  onChange={(e) => setRunFullBundle(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Include full Vite production build
              </label>
              <button
                type="button"
                onClick={handleRunSelfBuild}
                disabled={buildingSelf}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {buildingSelf ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cpu className="h-4 w-4" />}
                Run Genuine Self-Build
              </button>
            </div>
          </div>

          {selfBuildReport && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  Latest Self-Build: {selfBuildReport.version.versionId}
                </span>
                <span
                  className={`font-mono text-xs font-semibold ${
                    selfBuildReport.ok ? 'text-teal-700' : 'text-red-700'
                  }`}
                >
                  {selfBuildReport.ok ? 'VERIFIED & REGISTERED' : 'FAILED'} ·{' '}
                  {selfBuildReport.version.durationMs}ms
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {selfBuildReport.steps.map((s) => (
                  <div key={s.name} className="flex items-start justify-between gap-3 py-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">{s.name}</div>
                      <div className="text-slate-600">{s.detail}</div>
                    </div>
                    <span
                      className={`font-mono font-semibold shrink-0 ${
                        s.ok ? 'text-teal-700' : 'text-red-700'
                      }`}
                    >
                      {s.ok ? 'PASS' : 'FAIL'} ({s.durationMs}ms)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <History className="h-4 w-4" />
              Registered Self-Build Versions &amp; Rollback
            </div>
            {versions.length === 0 ? (
              <p className="text-xs text-slate-500">
                No self-build versions registered yet. Run a Genuine Self-Build above to create the
                first verified version receipt.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {versions.map((v) => {
                  const isActive = v.versionId === activeVersionId;
                  return (
                    <div
                      key={v.versionId}
                      className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                          <span className="font-mono">{v.versionId}</span>
                          <span>· {v.label}</span>
                          {isActive && (
                            <span className="font-mono text-teal-700">[ACTIVE]</span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {v.sourceFileCount} files · {v.dependenciesResolved} deps · hash{' '}
                          {v.contentHash} · {v.durationMs}ms · {v.status}
                        </div>
                      </div>
                      {v.status === 'verified' && !isActive && (
                        <button
                          type="button"
                          onClick={() => handleRollback(v.versionId)}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Rollback
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: LINUX EXECUTION BOUNDARY VERIFIER */}
      {activeTab === 'boundary' && (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-200 bg-white p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900">
                Live Linux Execution Boundary Proof
              </div>
              <p className="text-xs text-slate-600">
                Runs hostile probe scripts inside the sandbox to prove host filesystem confinement,
                child-process spawn denial, outbound network blocking, and secret isolation.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunBoundaryCheck}
              disabled={checkingBoundary}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-md bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 shrink-0"
            >
              {checkingBoundary ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Run Live Boundary Proof
            </button>
          </div>

          {boundaryReport && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="font-mono text-xs text-slate-600">
                  {boundaryReport.platform} · Node {boundaryReport.nodeVersion} · chmod{' '}
                  {boundaryReport.sandboxChmod} · prlimit:{' '}
                  {boundaryReport.prlimitAvailable ? 'ON' : 'N/A'}
                </div>
                <span
                  className={`font-mono text-xs font-semibold ${
                    boundaryReport.allEnforced ? 'text-teal-700' : 'text-red-700'
                  }`}
                >
                  {boundaryReport.allEnforced ? 'ALL BOUNDARIES ENFORCED' : 'BOUNDARY GAP'}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {boundaryReport.checks.map((c) => (
                  <div key={c.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      <div className="text-slate-600">{c.detail}</div>
                    </div>
                    <span
                      className={`font-mono font-semibold shrink-0 ${
                        c.blocked ? 'text-teal-700' : 'text-red-700'
                      }`}
                    >
                      {c.blocked ? 'BLOCKED' : 'EXPOSED'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
