import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Archive,
  CheckCircle2,
  Cpu,
  FolderInput,
  GitBranch,
  HardDrive,
  Layers,
  Link2,
  Loader2,
  Lock,
  Network,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  ColorDomainKind,
  DimensionalMappingReconciliation,
  FederatedSystemRecord,
  GenerativeSystemsSnapshot,
  MobileSwarmFormation,
  SemanticSpacetimeRelation,
  SolverFile,
  SubjectSpaceRegistration,
  SubstructureInspectionReport,
} from '../types/automind';

interface GenerativeSystemsViewProps {
  adminToken: string;
  onApplyGeneratedFiles: (files: SolverFile[], summary: string) => void;
  onGoToMorphology: () => void;
  onGoToSettings: () => void;
}

interface AuthoritiesPayload {
  provenance: {
    sourceRepository: string;
    sourceCommit: string;
    vendoredAt: string;
    fileCount: number;
    files: Array<{ remotePath: string; sha256: string; bytes: number }>;
  };
  dimensionalReconciliation: DimensionalMappingReconciliation;
  baseTable: Record<
    number,
    {
      index: number;
      dimension: string;
      aspect: string;
      polarity: string;
      mode: string;
      interrogative: string;
      sense: string;
      keynote: string;
      statement: string;
      theme: string;
    }
  >;
  toneTable: Record<
    number,
    { theme: string; departmentSense: string; centerBinary: string }
  >;
}

type GenerativeTab = 'systems' | 'swarms' | 'assemble' | 'substructure';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function lifecycleLabel(status: FederatedSystemRecord['lifecycle']): string {
  switch (status) {
    case 'active':
      return 'Active in RAM';
    case 'partially-instantiated':
      return 'Partial Wake';
    case 'suspended-offloaded':
      return 'Dormant (Offloaded)';
    case 'dissolved':
      return 'Dissolved (History Kept)';
  }
}

function lifecycleStyle(status: FederatedSystemRecord['lifecycle']): string {
  switch (status) {
    case 'active':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'partially-instantiated':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'suspended-offloaded':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    case 'dissolved':
      return 'bg-rose-50 text-rose-700 border-rose-200';
  }
}

export function GenerativeSystemsView({
  adminToken,
  onApplyGeneratedFiles,
  onGoToMorphology,
  onGoToSettings,
}: GenerativeSystemsViewProps) {
  const [tab, setTab] = useState<GenerativeTab>('systems');
  const [snapshot, setSnapshot] = useState<GenerativeSystemsSnapshot | null>(null);
  const [authorities, setAuthorities] = useState<AuthoritiesPayload | null>(null);
  const [subjects, setSubjects] = useState<SubjectSpaceRegistration[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Selected items
  const [selectedSystemId, setSelectedSystemId] = useState<string>('');
  const [selectedSwarmId, setSelectedSwarmId] = useState<string>('');

  // Mutation / unfinished op input
  const [unfinishedTitle, setUnfinishedTitle] = useState('Resume structural alignment pass');
  const [stateNote, setStateNote] = useState('');

  // Contextual system assembly form
  const [asmName, setAsmName] = useState('Research Synthesis Workbench');
  const [asmPurpose, setAsmPurpose] = useState(
    'Ingest, analyze, organize, and preserve multi-domain computational workflows'
  );
  const [asmOccasion, setAsmOccasion] = useState('research');
  const [asmSubjectId, setAsmSubjectId] = useState('');
  const [asmVisibility, setAsmVisibility] = useState<'federated' | 'private'>('federated');
  const [asmVerifySandbox, setAsmVerifySandbox] = useState(true);

  // Mesh link & invoke form
  const [linkFromId, setLinkFromId] = useState('');
  const [linkToId, setLinkToId] = useState('');
  const [linkRelation, setLinkRelation] = useState<SemanticSpacetimeRelation>('EXPRESSES');
  const [linkLabel, setLinkLabel] = useState('federated-exchange');
  const [invokeAction, setInvokeAction] = useState('inspect-capabilities');
  const [invokeAutoWake, setInvokeAutoWake] = useState(true);
  const [lastInvokeResult, setLastInvokeResult] = useState<Record<string, unknown> | null>(null);

  // Swarm form & dispatch
  const [swarmName, setSwarmName] = useState('Cross-System Research Swarm');
  const [swarmPurpose, setSwarmPurpose] = useState(
    'Visit federated systems, adapt models via Klein bridge, and carry non-private discoveries'
  );
  const [swarmOccasion, setSwarmOccasion] = useState('cross-system-synthesis');
  const [swarmSubjectId, setSwarmSubjectId] = useState('');
  const [visitTargetId, setVisitTargetId] = useState('');
  const [visitIntent, setVisitIntent] = useState('analyze-and-contribute');
  const [visitContribKey, setVisitContribKey] = useState('swarmInsight');
  const [visitAutoWake, setVisitAutoWake] = useState(true);
  const [recomposeName, setRecomposeName] = useState('Recomposed Field Swarm');
  const [recomposeOccasion, setRecomposeOccasion] = useState('creative-adaptation');
  const [recomposePurpose, setRecomposePurpose] = useState(
    'Carry acquired properties into a new occasion while preserving constituent identity'
  );

  // Substructure inspector
  const [subGate, setSubGate] = useState(1);
  const [subLine, setSubLine] = useState(1);
  const [subColor, setSubColor] = useState(4);
  const [subTone, setSubTone] = useState(1);
  const [subBase, setSubBase] = useState(5);
  const [subDomain, setSubDomain] = useState<ColorDomainKind>('motivation');
  const [subReport, setSubReport] = useState<SubstructureInspectionReport | null>(null);

  const authHeaders = useMemo(() => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminToken.trim()) {
      h.Authorization = `Bearer ${adminToken.trim()}`;
    }
    return h;
  }, [adminToken]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [stateRes, authRes, morphRes] = await Promise.all([
        fetch('/api/generative/state', { headers: authHeaders }),
        fetch('/api/generative/authorities', { headers: authHeaders }),
        fetch('/api/morphology/state', { headers: authHeaders }),
      ]);
      if (!stateRes.ok) {
        const body = (await stateRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Failed to load generative state (${stateRes.status})`);
      }
      const stateData = (await stateRes.json()) as GenerativeSystemsSnapshot;
      setSnapshot(stateData);

      if (authRes.ok) {
        setAuthorities((await authRes.json()) as AuthoritiesPayload);
      }
      if (morphRes.ok) {
        const morphData = (await morphRes.json()) as { subjects?: SubjectSpaceRegistration[] };
        const subs = Array.isArray(morphData.subjects) ? morphData.subjects : [];
        setSubjects(subs);
        if (!asmSubjectId && subs[0]) setAsmSubjectId(subs[0].id);
        if (!swarmSubjectId && subs[0]) setSwarmSubjectId(subs[0].id);
      }

      if (stateData.systems.length > 0) {
        setSelectedSystemId((prev) =>
          prev && stateData.systems.some((s) => s.id === prev) ? prev : stateData.systems[0].id
        );
        setLinkFromId((prev) =>
          prev && stateData.systems.some((s) => s.id === prev) ? prev : stateData.systems[0].id
        );
        setLinkToId((prev) =>
          prev && stateData.systems.some((s) => s.id === prev)
            ? prev
            : stateData.systems[Math.min(1, stateData.systems.length - 1)].id
        );
        setVisitTargetId((prev) =>
          prev && stateData.systems.some((s) => s.id === prev) ? prev : stateData.systems[0].id
        );
      }
      if (stateData.swarms.length > 0) {
        setSelectedSwarmId((prev) =>
          prev && stateData.swarms.some((sw) => sw.id === prev) ? prev : stateData.swarms[0].id
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Generative Systems.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, asmSubjectId, swarmSubjectId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const inspectSub = useCallback(async () => {
    try {
      const res = await fetch('/api/generative/substructure/inspect', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          gate: subGate,
          line: subLine,
          color: subColor,
          tone: subTone,
          base: subBase,
          domain: subDomain,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { report: SubstructureInspectionReport };
        setSubReport(data.report);
      }
    } catch {
      // Ignore transient inspection error
    }
  }, [authHeaders, subGate, subLine, subColor, subTone, subBase, subDomain]);

  useEffect(() => {
    void inspectSub();
  }, [inspectSub]);

  const selectedSystem: FederatedSystemRecord | null = useMemo(
    () => snapshot?.systems.find((s) => s.id === selectedSystemId) ?? snapshot?.systems[0] ?? null,
    [snapshot, selectedSystemId]
  );

  const selectedSwarm: MobileSwarmFormation | null = useMemo(
    () => snapshot?.swarms.find((sw) => sw.id === selectedSwarmId) ?? snapshot?.swarms[0] ?? null,
    [snapshot, selectedSwarmId]
  );

  const runAction = async (label: string, fn: () => Promise<string | void>) => {
    setBusyAction(label);
    setError(null);
    setNotice(null);
    try {
      const msg = await fn();
      await loadAll();
      if (msg) setNotice(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : `${label} failed.`);
    } finally {
      setBusyAction(null);
    }
  };

  const apiPost = async <T,>(url: string, payload: Record<string, unknown>): Promise<T> => {
    const res = await fetch(url, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) {
      throw new Error(body.error || `Request failed (${res.status})`);
    }
    return body;
  };

  const handleAssembleSystem = () =>
    runAction('assemble', async () => {
      const res = await apiPost<{ system: FederatedSystemRecord }>(
        '/api/generative/systems/assemble',
        {
          name: asmName,
          purpose: asmPurpose,
          occasion: asmOccasion,
          subjectId: asmSubjectId || undefined,
          visibility: asmVisibility,
          verifyInSandbox: asmVerifySandbox,
        }
      );
      setSelectedSystemId(res.system.id);
      setTab('systems');
      return `Assembled "${res.system.name}" at ${res.system.contactCode}${
        res.system.sandboxVerification?.ok ? ' (sandbox tests passed)' : ''
      }.`;
    });

  const handleStepPhase = (system: FederatedSystemRecord) =>
    runAction('phase', async () => {
      await apiPost(`/api/generative/systems/${system.id}/mutate`, {
        advancePhase: true,
        applicationStatePatch: stateNote.trim()
          ? { operatorNote: stateNote.trim(), lastMutatedAt: new Date().toISOString() }
          : { lastMutatedAt: new Date().toISOString() },
        note: stateNote.trim() || 'Phase space step',
      });
      setStateNote('');
      return `Advanced phase space for "${system.name}".`;
    });

  const handleAddUnfinishedOp = (system: FederatedSystemRecord) =>
    runAction('unfinished', async () => {
      if (!unfinishedTitle.trim()) return 'Enter an operation title first.';
      await apiPost(`/api/generative/systems/${system.id}/mutate`, {
        addUnfinishedOperation: {
          title: unfinishedTitle.trim(),
          stepIndex: 1,
          totalSteps: 3,
          pendingPayload: { occasion: system.occasion },
        },
        note: `Queued unfinished op: ${unfinishedTitle.trim()}`,
      });
      return `Recorded unfinished operation "${unfinishedTitle.trim()}" on "${system.name}".`;
    });

  const handleCheckpoint = (system: FederatedSystemRecord) =>
    runAction('checkpoint', async () => {
      const res = await apiPost<{ checkpoint: { versionId: string } }>(
        `/api/generative/systems/${system.id}/checkpoint`,
        { label: `studio-tick-${system.phaseSpace.tick}` }
      );
      return `Saved lossless MorphMir checkpoint ${res.checkpoint.versionId}.`;
    });

  const handleSuspendOffload = (system: FederatedSystemRecord) =>
    runAction('suspend', async () => {
      const res = await apiPost<{ freedMemoryBytes: number }>(
        `/api/generative/systems/${system.id}/suspend-offload`,
        { reason: 'Studio suspend & offload' }
      );
      return `Suspended "${system.name}" and offloaded ${formatBytes(res.freedMemoryBytes)} from active RAM.`;
    });

  const handleDissolve = (system: FederatedSystemRecord) =>
    runAction('dissolve', async () => {
      await apiPost(`/api/generative/systems/${system.id}/dissolve`, {
        reason: 'Studio dissolution (history preserved)',
      });
      return `Dissolved active runtime for "${system.name}"; identity and landed checkpoints remain intact.`;
    });

  const handleReconstruct = (
    system: FederatedSystemRecord,
    opts?: { versionId?: string; partialConstituentIds?: string[] }
  ) =>
    runAction('reconstruct', async () => {
      const res = await apiPost<{
        operationKind: string;
        restoredVersionId: string;
        verifiedSha256: string;
      }>(`/api/generative/systems/${system.id}/reconstruct`, opts ?? {});
      return `Completed ${res.operationKind} from ${res.restoredVersionId} (SHA-256 ${res.verifiedSha256.slice(
        0,
        12
      )}).`;
    });

  const handleTogglePermission = (
    system: FederatedSystemRecord,
    patch: Record<string, unknown>
  ) =>
    runAction('permissions', async () => {
      await apiPost(`/api/generative/systems/${system.id}/permissions`, patch);
      return `Updated federated permission boundary for "${system.name}".`;
    });

  const handleLinkSystems = () =>
    runAction('link', async () => {
      await apiPost('/api/generative/mesh/link', {
        fromSystemId: linkFromId,
        toSystemId: linkToId,
        relation: linkRelation,
        label: linkLabel,
      });
      return `Connected systems via ${linkRelation} mesh link.`;
    });

  const handleInvokeMesh = () =>
    runAction('invoke', async () => {
      const res = await apiPost<Record<string, unknown>>('/api/generative/mesh/invoke', {
        fromSystemId: linkFromId,
        targetSystemId: linkToId,
        action: invokeAction,
        autoWake: invokeAutoWake,
      });
      setLastInvokeResult(res);
      return `Mesh invocation "${invokeAction}" succeeded (wokeDormant=${String(
        res.wokeDormantSystem
      )}).`;
    });

  const handleFormSwarm = () =>
    runAction('form-swarm', async () => {
      const res = await apiPost<{ swarm: MobileSwarmFormation }>('/api/generative/swarms/form', {
        name: swarmName,
        purpose: swarmPurpose,
        occasion: swarmOccasion,
        subjectId: swarmSubjectId || undefined,
      });
      setSelectedSwarmId(res.swarm.id);
      return `Formed mobile swarm "${res.swarm.name}" over the 4 established factories.`;
    });

  const handleSwarmVisit = (swarm: MobileSwarmFormation) =>
    runAction('swarm-visit', async () => {
      const res = await apiPost<{ visit: { summary: string; wokeDormantSystem: boolean } }>(
        `/api/generative/swarms/${swarm.id}/visit`,
        {
          targetSystemId: visitTargetId,
          intent: visitIntent,
          autoWake: visitAutoWake,
          contribution: visitContribKey.trim()
            ? {
                key: visitContribKey.trim(),
                value: { fromSwarm: swarm.name, intent: visitIntent, at: new Date().toISOString() },
              }
            : undefined,
        }
      );
      return res.visit.summary;
    });

  const handleRecomposeSwarm = (swarm: MobileSwarmFormation) =>
    runAction('recompose-swarm', async () => {
      const res = await apiPost<{ swarm: MobileSwarmFormation }>(
        `/api/generative/swarms/${swarm.id}/recompose`,
        {
          name: recomposeName,
          purpose: recomposePurpose,
          occasion: recomposeOccasion,
        }
      );
      setSelectedSwarmId(res.swarm.id);
      return `Recomposed "${swarm.name}" into "${res.swarm.name}" preserving constituent identity and lineage.`;
    });

  const handleSuspendSwarm = (swarm: MobileSwarmFormation) =>
    runAction('suspend-swarm', async () => {
      await apiPost(`/api/generative/swarms/${swarm.id}/suspend`, {});
      return `Suspended swarm "${swarm.name}" to MorphMir storage.`;
    });

  const handleReconstructSwarm = (swarm: MobileSwarmFormation) =>
    runAction('reconstruct-swarm', async () => {
      await apiPost(`/api/generative/swarms/${swarm.id}/reconstruct`, {});
      return `Reconstructed swarm "${swarm.name}" with intact constituent lineage.`;
    });

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-indigo-700">
            <Network className="h-4 w-4" />
            <span>Generative Address System · MorphMir Continuity · Mobile Swarms</span>
          </div>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">
            Generative Systems & Federated Mesh
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Assemble individual computational systems relative to a human Subject in Space (Position 5),
            suspend and genuinely offload dormant systems to lossless MorphMir storage, restore them
            bit-for-bit across restarts, and dispatch mobile swarms across the 4 established factories.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onGoToMorphology}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Layers className="h-3.5 w-3.5" />
            Subject Mesh ({subjects.length})
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Summary metrics strip */}
      {snapshot && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Registered Systems</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
              {snapshot.stats.totalSystems}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Active / Partial</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-emerald-700">
              {snapshot.stats.activeSystems} / {snapshot.stats.partiallyInstantiatedSystems}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Dormant Offloaded</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-700">
              {snapshot.stats.dormantOffloadedSystems}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Active RAM Held</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
              {formatBytes(snapshot.stats.activeInMemoryBytes)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">MorphMir Checkpoints</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-indigo-700">
              {snapshot.stats.totalCheckpoints}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Swarms / Mesh Links</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
              {snapshot.stats.totalSwarms} / {snapshot.stats.totalMeshLinks}
            </div>
          </div>
        </div>
      )}

      {/* Alerts */}
      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          {error.toLowerCase().includes('auth') || error.toLowerCase().includes('token') ? (
            <button
              type="button"
              onClick={onGoToSettings}
              className="shrink-0 rounded border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              Open Settings
            </button>
          ) : null}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {(
          [
            { id: 'systems', label: 'Systems & Continuity', icon: HardDrive },
            { id: 'swarms', label: 'Mobile Swarms', icon: GitBranch },
            { id: 'assemble', label: 'Assemble & Mesh', icon: Sparkles },
            { id: 'substructure', label: 'Substructure & Authorities', icon: ShieldCheck },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === id
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: SYSTEMS & CONTINUITY */}
      {tab === 'systems' && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* System list */}
          <div className="space-y-3 lg:col-span-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Federated Systems</h2>
              <button
                type="button"
                onClick={() => setTab('assemble')}
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Assemble New
              </button>
            </div>

            {!snapshot || snapshot.systems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
                <p>No federated computational systems assembled yet.</p>
                <button
                  type="button"
                  onClick={() => setTab('assemble')}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Assemble First System
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {snapshot.systems.map((sys) => {
                  const selected = selectedSystem?.id === sys.id;
                  return (
                    <button
                      key={sys.id}
                      type="button"
                      onClick={() => setSelectedSystemId(sys.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                        selected
                          ? 'border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-500/20'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium text-slate-900">{sys.name}</div>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-medium ${lifecycleStyle(
                            sys.lifecycle
                          )}`}
                        >
                          {lifecycleLabel(sys.lifecycle)}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        Contact: {sys.contactCode}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <span>{sys.subjectName} · {sys.occasion}</span>
                        <span className="tabular-nums">
                          {sys.inMemoryLoaded
                            ? formatBytes(sys.activeRuntime?.estimatedMemoryBytes ?? 0)
                            : '0 B RAM'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* System detail */}
          <div className="lg:col-span-8">
            {!selectedSystem ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Select or assemble a system to inspect its state space, phase trajectory, and MorphMir checkpoints.
              </div>
            ) : (
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-slate-900">{selectedSystem.name}</h2>
                      <span
                        className={`rounded border px-2 py-0.5 text-xs font-medium ${lifecycleStyle(
                          selectedSystem.lifecycle
                        )}`}
                      >
                        {lifecycleLabel(selectedSystem.lifecycle)}
                      </span>
                      <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700">
                        {selectedSystem.operationKind}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{selectedSystem.purpose}</p>
                    <div className="mt-2 space-y-0.5 font-mono text-xs text-slate-500">
                      <div>Contact (Base boundary): {selectedSystem.contactCode}</div>
                      <div>Full 13-Field Address: {selectedSystem.canonicalCode}</div>
                      <div>Subject (Space Pos 5): {selectedSystem.subjectName} ({selectedSystem.subjectAddress})</div>
                    </div>
                  </div>
                </div>

                {/* Lifecycle Action Bar */}
                <div className="flex flex-wrap items-center gap-2">
                  {selectedSystem.inMemoryLoaded ? (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleStepPhase(selectedSystem)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Activity className="h-3.5 w-3.5" />
                        Step Phase Space
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleCheckpoint(selectedSystem)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Save Checkpoint
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleSuspendOffload(selectedSystem)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                      >
                        <PauseCircle className="h-3.5 w-3.5" />
                        Suspend & Offload RAM
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleDissolve(selectedSystem)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Dissolve (Keep History)
                      </button>
                      {selectedSystem.activeRuntime?.workspaceFiles?.length ? (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyGeneratedFiles(
                              selectedSystem.activeRuntime!.workspaceFiles,
                              `Loaded Generative System "${selectedSystem.name}"`
                            );
                            setNotice(
                              `Loaded ${selectedSystem.activeRuntime!.workspaceFiles.length} files from "${selectedSystem.name}" into Studio (Undo available).`
                            );
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                        >
                          <FolderInput className="h-3.5 w-3.5" />
                          Load Files to Studio
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleReconstruct(selectedSystem)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reconstruct Exact (MorphMir)
                      </button>
                      {selectedSystem.constituentIds.length > 1 && (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            handleReconstruct(selectedSystem, {
                              partialConstituentIds: selectedSystem.constituentIds.slice(0, 2),
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Partial Wake (2 Constituents)
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* State Space & Phase Space Grid */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="text-xs font-semibold text-slate-800">
                      State Space & Phase Space
                    </div>
                    <dl className="mt-2 space-y-1 text-xs text-slate-700">
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">FractalAddressSpace</dt>
                        <dd className="font-mono tabular-nums">
                          depth {selectedSystem.fractalStateSpace.depth} · {selectedSystem.fractalStateSpace.totalStates}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Phase Tick / Seed</dt>
                        <dd className="font-mono tabular-nums">
                          t={selectedSystem.phaseSpace.tick} · seed {selectedSystem.phaseSpace.seed}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Phase Vector</dt>
                        <dd className="font-mono">
                          [{selectedSystem.phaseSpace.currentVector.map((n) => n.toFixed(2)).join(', ')}]
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Emergent P (Space)</dt>
                        <dd className="font-mono">
                          {selectedSystem.phaseSpace.structuralDynamics.emergentP
                            ? `[${selectedSystem.phaseSpace.structuralDynamics.emergentP
                                .map((n) => Number(n).toFixed(2))
                                .join(', ')}]`
                            : selectedSystem.phaseSpace.structuralDynamics.readoutStatus}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Active RAM Footprint</dt>
                        <dd className="font-mono tabular-nums">
                          {selectedSystem.inMemoryLoaded
                            ? formatBytes(selectedSystem.activeRuntime?.estimatedMemoryBytes ?? 0)
                            : '0 B (evicted from RAM)'}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">
                        Federated Permission Boundary
                      </span>
                      <Lock className="h-3.5 w-3.5 text-slate-500" />
                    </div>
                    <div className="mt-2 space-y-1.5 text-xs text-slate-700">
                      <div className="flex items-center justify-between">
                        <span>Visibility</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleTogglePermission(selectedSystem, {
                              visibility:
                                selectedSystem.permissions.visibility === 'federated'
                                  ? 'private'
                                  : 'federated',
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium hover:bg-slate-50"
                        >
                          {selectedSystem.permissions.visibility}
                        </button>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Allow Swarm Visits</span>
                        <input
                          type="checkbox"
                          checked={selectedSystem.permissions.allowSwarmVisit}
                          onChange={(e) =>
                            handleTogglePermission(selectedSystem, {
                              allowSwarmVisit: e.target.checked,
                            })
                          }
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Allow Wake-on-Demand</span>
                        <input
                          type="checkbox"
                          checked={selectedSystem.permissions.allowWakeOnDemand}
                          onChange={(e) =>
                            handleTogglePermission(selectedSystem, {
                              allowWakeOnDemand: e.target.checked,
                            })
                          }
                        />
                      </div>
                      <div className="flex items-center justify-between text-slate-500">
                        <span>Private State Export</span>
                        <span className="font-mono">
                          {selectedSystem.permissions.allowPrivateStateExport ? 'enabled' : 'blocked'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Unfinished Operations & Live State Mutation */}
                {selectedSystem.inMemoryLoaded && selectedSystem.activeRuntime && (
                  <div className="rounded-lg border border-slate-200 p-3.5">
                    <div className="text-xs font-semibold text-slate-800">
                      Unfinished Operations & Live State ({selectedSystem.activeRuntime.unfinishedOperations.length})
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={unfinishedTitle}
                        onChange={(e) => setUnfinishedTitle(e.target.value)}
                        placeholder="Unfinished operation title..."
                        className="min-w-[220px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleAddUnfinishedOp(selectedSystem)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Queue Unfinished Op
                      </button>
                    </div>
                    {selectedSystem.activeRuntime.unfinishedOperations.length > 0 && (
                      <ul className="mt-2.5 divide-y divide-slate-100 text-xs">
                        {selectedSystem.activeRuntime.unfinishedOperations.map((op) => (
                          <li key={op.id} className="flex items-center justify-between py-1.5">
                            <div>
                              <span className="font-medium text-slate-800">{op.title}</span>
                              <span className="ml-2 font-mono text-[11px] text-slate-500">
                                {op.continuationCursor}
                              </span>
                            </div>
                            <span className="tabular-nums text-slate-600">
                              step {op.stepIndex}/{op.totalSteps} · {op.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* Versioned MorphMir Checkpoints */}
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <div className="text-xs font-semibold text-slate-800">
                    Lossless MorphMir Checkpoints ({selectedSystem.checkpoints.length})
                  </div>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-1.5 pr-3 font-medium">Version</th>
                          <th className="py-1.5 pr-3 font-medium">Label</th>
                          <th className="py-1.5 pr-3 font-medium">Tick</th>
                          <th className="py-1.5 pr-3 font-medium">Size</th>
                          <th className="py-1.5 pr-3 font-medium">SHA-256</th>
                          <th className="py-1.5 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedSystem.checkpoints.map((cp) => (
                          <tr key={cp.versionId}>
                            <td className="py-1.5 pr-3 font-mono text-slate-800">{cp.versionId}</td>
                            <td className="py-1.5 pr-3 text-slate-600">{cp.label}</td>
                            <td className="py-1.5 pr-3 tabular-nums text-slate-700">{cp.phaseTick}</td>
                            <td className="py-1.5 pr-3 tabular-nums text-slate-600">
                              {formatBytes(cp.byteLength)} ({cp.chunkCount} chunks)
                            </td>
                            <td className="py-1.5 pr-3 font-mono text-slate-500">
                              {cp.stateSha256.slice(0, 12)}
                            </td>
                            <td className="py-1.5 text-right">
                              <button
                                type="button"
                                disabled={Boolean(busyAction)}
                                onClick={() =>
                                  handleReconstruct(selectedSystem, { versionId: cp.versionId })
                                }
                                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Restore Version
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* History Timeline */}
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <div className="text-xs font-semibold text-slate-800">
                    Landed Lifecycle History ({selectedSystem.history.length})
                  </div>
                  <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto text-xs">
                    {[...selectedSystem.history].reverse().map((h) => (
                      <li key={h.id} className="flex items-start justify-between gap-2 text-slate-600">
                        <div>
                          <span className="font-mono font-medium text-slate-800">[{h.operation}]</span>{' '}
                          <span>{h.summary}</span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {new Date(h.timestamp).toLocaleTimeString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MOBILE SWARMS */}
      {tab === 'swarms' && (
        <div className="space-y-5">
          {/* 4 Established Factories Banner */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900">
                4 Established Factory Authorities (Swarms Orchestrate — Never a 5th Factory)
              </div>
              <div className="flex flex-wrap gap-2 font-mono text-xs">
                {['tool-factory', 'neural-net-maker', 'model-maker', 'foundry'].map((f) => (
                  <span
                    key={f}
                    className="rounded border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-slate-700"
                  >
                    {f}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left column: Form new swarm + list */}
            <div className="space-y-4 lg:col-span-5">
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <h2 className="text-sm font-semibold text-slate-900">Form Mobile Swarm</h2>
                <input
                  type="text"
                  value={swarmName}
                  onChange={(e) => setSwarmName(e.target.value)}
                  placeholder="Swarm name"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
                <input
                  type="text"
                  value={swarmOccasion}
                  onChange={(e) => setSwarmOccasion(e.target.value)}
                  placeholder="Occasion (e.g. research-sprint, creative-build)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
                <textarea
                  rows={2}
                  value={swarmPurpose}
                  onChange={(e) => setSwarmPurpose(e.target.value)}
                  placeholder="Purpose of this swarm formation..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
                {subjects.length > 0 && (
                  <select
                    value={swarmSubjectId}
                    onChange={(e) => setSwarmSubjectId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  >
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        Subject: {sub.displayName} ({sub.chart.type})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={handleFormSwarm}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busyAction === 'form-swarm' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Form Contextual Swarm
                </button>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Registered Swarms ({snapshot?.swarms.length ?? 0})
                </h3>
                {(snapshot?.swarms ?? []).map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => setSelectedSwarmId(sw.id)}
                    className={`w-full rounded-xl border p-3.5 text-left ${
                      selectedSwarm?.id === sw.id
                        ? 'border-indigo-500 bg-indigo-50/40'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">{sw.name}</span>
                      <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-700">
                        {sw.lifecycle}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      {sw.occasion} · {sw.constituents.length} constituents · {sw.visitHistory.length}{' '}
                      visits
                    </div>
                    {sw.parentSwarmId && (
                      <div className="mt-1 font-mono text-[11px] text-indigo-700">
                        Recomposed from {sw.parentSwarmId}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Right column: Selected Swarm Controls & Lineage */}
            <div className="lg:col-span-7">
              {!selectedSwarm ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  Form or select a swarm to dispatch cross-system visits and inspect constituent lineage.
                </div>
              ) : (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">{selectedSwarm.name}</h2>
                      <p className="text-xs text-slate-600">{selectedSwarm.purpose}</p>
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        Contact: {selectedSwarm.contactCode} · Klein receipts: {selectedSwarm.kleinReceiptsCount}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {selectedSwarm.inMemoryLoaded ? (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => handleSuspendSwarm(selectedSwarm)}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900"
                        >
                          Suspend Swarm
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => handleReconstructSwarm(selectedSwarm)}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white"
                        >
                          Reconstruct Swarm
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Dispatch Cross-System Visit */}
                  <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="text-xs font-semibold text-slate-800">
                      Dispatch Cross-System Visit (Klein-Witnessed)
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <select
                        value={visitTargetId}
                        onChange={(e) => setVisitTargetId(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        {(snapshot?.systems ?? []).map((sys) => (
                          <option key={sys.id} value={sys.id}>
                            {sys.name} ({sys.lifecycle})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={visitIntent}
                        onChange={(e) => setVisitIntent(e.target.value)}
                        placeholder="Visit intent"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <input
                          type="text"
                          value={visitContribKey}
                          onChange={(e) => setVisitContribKey(e.target.value)}
                          placeholder="Contribution key (optional)"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                        />
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={visitAutoWake}
                            onChange={(e) => setVisitAutoWake(e.target.checked)}
                          />
                          Wake dormant target
                        </label>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busyAction) || !visitTargetId}
                        onClick={() => handleSwarmVisit(selectedSwarm)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Visit System
                      </button>
                    </div>
                  </div>

                  {/* Recompose Swarm */}
                  <div className="space-y-2 rounded-lg border border-slate-200 p-3.5">
                    <div className="text-xs font-semibold text-slate-800">
                      Recompose for New Occasion (Preserves Constituent Identity & Acquired Properties)
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={recomposeName}
                        onChange={(e) => setRecomposeName(e.target.value)}
                        placeholder="New formation name"
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={recomposeOccasion}
                        onChange={(e) => setRecomposeOccasion(e.target.value)}
                        placeholder="New occasion"
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={recomposePurpose}
                        onChange={(e) => setRecomposePurpose(e.target.value)}
                        placeholder="New purpose"
                        className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleRecomposeSwarm(selectedSwarm)}
                        className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                      >
                        Recompose
                      </button>
                    </div>
                  </div>

                  {/* Constituents & Acquired Lineage */}
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      Swarm Constituents ({selectedSwarm.constituents.length})
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {selectedSwarm.constituents.map((c) => (
                        <div
                          key={c.constituentId}
                          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-slate-900">
                              {c.name} <span className="text-slate-500">({c.bantuConcord})</span>
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">{c.contactCode}</span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-600">
                            Lineage formations: {c.lineageFormationIds.join(' -> ')} · Acquired properties:{' '}
                            {c.acquiredProperties.length}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Visit Trace */}
                  {selectedSwarm.visitHistory.length > 0 && (
                    <div>
                      <div className="text-xs font-semibold text-slate-800">
                        Cross-System Visit History ({selectedSwarm.visitHistory.length})
                      </div>
                      <ul className="mt-1.5 space-y-1.5 text-xs">
                        {[...selectedSwarm.visitHistory].reverse().map((v) => (
                          <li
                            key={v.id}
                            className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-slate-700"
                          >
                            <div className="font-medium text-slate-900">
                              {v.targetSystemName} · {v.intent}
                              {v.wokeDormantSystem ? ' (woke dormant system)' : ''}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                              Klein {v.kleinEvaluationId} · Ops: {v.factoryOpsExecuted.join(', ')}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CONTEXTUAL ASSEMBLY & FEDERATED MESH */}
      {tab === 'assemble' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Contextual Generative System Assembly
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Produces a new executable formation from existing constituents relative to a human
                Subject in Space (Position 5), purpose, and occasion — distinct from exact restoration.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                {
                  name: 'Research Synthesis Workbench',
                  occasion: 'research',
                  purpose: 'Ingest, analyze, organize, and verify cross-disciplinary research artifacts',
                },
                {
                  name: 'Creative Worldbuilding Studio',
                  occasion: 'creative-worldbuilding',
                  purpose: 'Compose interactive media, spatial lore, and generative prototypes',
                },
                {
                  name: 'Operations Command Console',
                  occasion: 'engineering-ops',
                  purpose: 'Monitor federated services, verify invariants, and coordinate repairs',
                },
              ].map((preset) => (
                <button
                  key={preset.occasion}
                  type="button"
                  onClick={() => {
                    setAsmName(preset.name);
                    setAsmOccasion(preset.occasion);
                    setAsmPurpose(preset.purpose);
                  }}
                  className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                >
                  Preset: {preset.occasion}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">System Name</label>
                <input
                  type="text"
                  value={asmName}
                  onChange={(e) => setAsmName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Occasion</label>
                  <input
                    type="text"
                    value={asmOccasion}
                    onChange={(e) => setAsmOccasion(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Visibility</label>
                  <select
                    value={asmVisibility}
                    onChange={(e) => setAsmVisibility(e.target.value as 'federated' | 'private')}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="federated">Federated (Discoverable at Base)</option>
                    <option value="private">Private (Owner Only)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Human Subject in Space (Position 5)
                </label>
                {subjects.length > 0 ? (
                  <select
                    value={asmSubjectId}
                    onChange={(e) => setAsmSubjectId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.displayName} · {sub.chart.type} ({sub.chart.profile}) · {sub.ontologicalAddress}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    Uses default registered subject (or register a custom Human Design chart in Subject Mesh).
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Purpose / Mission</label>
                <textarea
                  rows={3}
                  value={asmPurpose}
                  onChange={(e) => setAsmPurpose(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={asmVerifySandbox}
                  onChange={(e) => setAsmVerifySandbox(e.target.checked)}
                />
                Verify generated executable system in isolated Linux sandbox
              </label>

              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={handleAssembleSystem}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {busyAction === 'assemble' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Cpu className="h-4 w-4" />
                )}
                Assemble & Register Generative System
              </button>
            </div>
          </div>

          {/* Federated Mesh Link & Cross-System Invoke */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Federated Mesh Links & Wake-on-Demand
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Connect independent systems via Semantic SpaceTime relations and invoke dormant targets
                on demand without exposing private state below Base.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Source System</label>
                <select
                  value={linkFromId}
                  onChange={(e) => setLinkFromId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {(snapshot?.systems ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.lifecycle})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Target System</label>
                <select
                  value={linkToId}
                  onChange={(e) => setLinkToId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {(snapshot?.systems ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.lifecycle})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              <select
                value={linkRelation}
                onChange={(e) => setLinkRelation(e.target.value as SemanticSpacetimeRelation)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="EXPRESSES">EXPRESSES</option>
                <option value="CONTAINS">CONTAINS</option>
                <option value="FOLLOWS">FOLLOWS</option>
                <option value="NEAR">NEAR</option>
              </select>
              <input
                type="text"
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
                placeholder="Link label"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={Boolean(busyAction) || !linkFromId || !linkToId}
                onClick={handleLinkSystems}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Link2 className="h-3.5 w-3.5" />
                Connect Mesh
              </button>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={invokeAction}
                  onChange={(e) => setInvokeAction(e.target.value)}
                  placeholder="Federated action name"
                  className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={invokeAutoWake}
                    onChange={(e) => setInvokeAutoWake(e.target.checked)}
                  />
                  Wake dormant
                </label>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || !linkFromId || !linkToId}
                  onClick={handleInvokeMesh}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Invoke Across Mesh
                </button>
              </div>

              {lastInvokeResult && (
                <pre className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] text-slate-700">
                  {JSON.stringify(lastInvokeResult, null, 2)}
                </pre>
              )}
            </div>

            {snapshot && snapshot.meshLinks.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <div className="text-xs font-semibold text-slate-800">
                  Active Mesh Links ({snapshot.meshLinks.length})
                </div>
                <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                  {snapshot.meshLinks.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-2">
                      <span>
                        <span className="font-mono text-slate-800">{m.fromSystemId}</span> —[{m.relation}]→{' '}
                        <span className="font-mono text-slate-800">{m.toSystemId}</span> ({m.label})
                      </span>
                      <span className="tabular-nums text-slate-500">{m.invocationCount} calls</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: SUBSTRUCTURE & AUTHORITIES */}
      {tab === 'substructure' && (
        <div className="space-y-5">
          {/* Interactive Domain-Scoped Color/Tone/Base Inspector */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-semibold text-slate-900">
              Domain-Scoped Substructure Inspector (Gate · Line · Color · Tone · Base)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Implements exact 69,120 mandala subdivisions, explicit Color domain lookup M(c, d),
              Tone separation (no direct Tone↔Line link), and harmonic/transference involution T(c) = 1 + ((c + 2) mod 6).
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-6">
              <div>
                <label className="block text-xs font-medium text-slate-700">Gate (1–64)</label>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={subGate}
                  onChange={(e) => setSubGate(Math.min(64, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Line (1–6)</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={subLine}
                  onChange={(e) => setSubLine(Math.min(6, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Color (1–6)</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={subColor}
                  onChange={(e) => setSubColor(Math.min(6, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Tone (1–6)</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={subTone}
                  onChange={(e) => setSubTone(Math.min(6, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Base (1–5)</label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={subBase}
                  onChange={(e) => setSubBase(Math.min(5, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Color Domain</label>
                <select
                  value={subDomain}
                  onChange={(e) => setSubDomain(e.target.value as ColorDomainKind)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="motivation">Motivation (P Sun/Earth)</option>
                  <option value="determination">Determination (D Sun/Earth)</option>
                  <option value="environment">Environment (D Nodes)</option>
                  <option value="view">View (P Nodes)</option>
                </select>
              </div>
            </div>

            {subReport && (
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                  <div className="font-semibold text-slate-900">
                    Color {subReport.colorEntry.index} ({subReport.colorEntry.domain})
                  </div>
                  <div className="mt-1 text-sm font-medium text-indigo-800">
                    {subReport.colorEntry.keynote} · {subReport.colorEntry.binaryModes.join(' / ')}
                  </div>
                  <div className="mt-1 text-slate-600">
                    {subReport.colorEntry.centerBinary} · {subReport.colorEntry.orientation}
                  </div>
                  <div className="mt-1 text-slate-600">
                    Harmonic Partner: Color {subReport.colorEntry.harmonicPartner} (
                    {subReport.colorEntry.harmonicPartnerKeynote})
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    Line↔Color: {subReport.relations.lineToColor}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                  <div className="font-semibold text-slate-900">
                    Tone {subReport.toneEntry.index} (Separate from Color)
                  </div>
                  <div className="mt-1 text-sm font-medium text-slate-900">
                    {subReport.toneEntry.theme} · {subReport.toneEntry.departmentSense}
                  </div>
                  <div className="mt-1 text-slate-600">
                    {subReport.toneEntry.centerBinary} · {subReport.toneEntry.orientation}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    Color↔Tone: {subReport.relations.colorToTone}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Tone↔Line: {subReport.relations.toneToLine}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                  <div className="font-semibold text-slate-900">
                    Base {subReport.baseEntry.index} · {subReport.baseEntry.dimension}
                  </div>
                  <div className="mt-1 text-sm font-medium text-slate-900">
                    {subReport.baseEntry.interrogative} · {subReport.baseEntry.aspect} ({subReport.baseEntry.mode})
                  </div>
                  <div className="mt-1 text-slate-600">
                    {subReport.baseEntry.polarity} · Sense: {subReport.baseEntry.sense}
                  </div>
                  <div className="mt-1 text-slate-600">
                    {subReport.baseEntry.statement} · {subReport.baseEntry.theme}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    Arc: {subReport.geometry.baseArc} (1 / 69,120)
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Base 1-5 Canonical Table & Reconciliation */}
          {authorities && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-base font-semibold text-slate-900">
                Base 1–5 Canonical Correspondence & Upstream Donor Reconciliation
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                {authorities.dimensionalReconciliation.discrepancyNote}
              </p>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">Base</th>
                      <th className="py-2 pr-3 font-medium">Dimension</th>
                      <th className="py-2 pr-3 font-medium">Question (COLORS p. 40)</th>
                      <th className="py-2 pr-3 font-medium">Polarity / Mode</th>
                      <th className="py-2 pr-3 font-medium">Sense / Keynote</th>
                      <th className="py-2 font-medium">Statement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[1, 2, 3, 4, 5].map((b) => {
                      const row = authorities.baseTable[b];
                      return (
                        <tr key={b}>
                          <td className="py-2 pr-3 font-mono font-semibold text-slate-900">Base {row.index}</td>
                          <td className="py-2 pr-3 font-medium text-indigo-800">{row.dimension}</td>
                          <td className="py-2 pr-3 font-semibold text-slate-900">{row.interrogative}</td>
                          <td className="py-2 pr-3 text-slate-600">
                            {row.polarity} · {row.mode}
                          </td>
                          <td className="py-2 pr-3 text-slate-600">
                            {row.sense} · {row.keynote}
                          </td>
                          <td className="py-2 text-slate-700">{row.statement}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <div className="font-semibold text-slate-900">
                  Vendored Upstream Source Authority ({authorities.provenance.fileCount} Verbatim Files)
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-600">
                  {authorities.provenance.sourceRepository} @ {authorities.provenance.sourceCommit}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
