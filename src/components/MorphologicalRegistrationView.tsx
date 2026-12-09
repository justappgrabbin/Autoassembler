import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  FolderInput,
  GitMerge,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  BantuConcordClass,
  BantuVerbalExtension,
  ConstituentKind,
  ConstitutedFormationReport,
  DualPolyhedronElement,
  DualPolyhedronLevel,
  MeshPiece,
  MorphologicalConstituent,
  MorphologicalOperationKind,
  SemanticSpacetimeRelation,
  SolverFile,
  SubjectSpaceRegistration,
} from '../types/automind';

interface MorphologicalRegistrationViewProps {
  activeWorkspaceId: string;
  adminToken: string;
  pieces: MeshPiece[];
  onApplyConstitutedFiles: (files: SolverFile[], summary: string) => void;
  onGoToAssembler: () => void;
  onGoToSettings: () => void;
}

interface MorphologyStatePayload {
  workspaceId: string;
  subjects: SubjectSpaceRegistration[];
  constituents: MorphologicalConstituent[];
  formations: ConstitutedFormationReport[];
  bantuConcords: Record<
    BantuConcordClass,
    { prefix: string; pluralPrefix: string; domain: string; axis: string }
  >;
  bantuExtensions: Record<
    BantuVerbalExtension,
    { suffix: string; role: string; effect: string }
  >;
  channelCount: number;
}

const OPERATIONS: Array<{ id: MorphologicalOperationKind; label: string; needsSecondary: boolean }> = [
  { id: 'agreement', label: 'Agreement (Concord Binding)', needsSecondary: true },
  { id: 'composition', label: 'Composition (Transitive Compound)', needsSecondary: true },
  { id: 'extraction', label: 'Extraction (Root Stem Isolation)', needsSecondary: false },
  { id: 'extension', label: 'Extension (Bantu Verbal Suffix)', needsSecondary: false },
  { id: 'inheritance', label: 'Inheritance (Lineage Propagation)', needsSecondary: true },
  { id: 'addition', label: 'Addition (Positional Affixation)', needsSecondary: false },
  { id: 'deletion', label: 'Deletion (Affix Pruning)', needsSecondary: false },
  { id: 'transformation', label: 'Transformation (Concord Class Shift)', needsSecondary: false },
];

const EXTENSIONS: Array<{ id: BantuVerbalExtension; label: string }> = [
  { id: 'causative', label: 'Causative (-ish-) · Trigger / Drive' },
  { id: 'applicative', label: 'Applicative (-i-) · Orient to Subject Space' },
  { id: 'reciprocal', label: 'Reciprocal (-an-) · Mutual Peer Exchange' },
  { id: 'stative', label: 'Stative (-ik-) · Verified Readiness State' },
  { id: 'passive', label: 'Passive (-w-) · Receptive Sink' },
  { id: 'reversive', label: 'Reversive (-u-) · Invert / Detach' },
];

const CONCORD_OPTIONS: Array<{ id: BantuConcordClass; label: string }> = [
  { id: 'cl1-subject', label: 'Class 1/2 (m-/wa-) · Subject / Agent' },
  { id: 'cl3-channel', label: 'Class 3/4 (m-/mi-) · Channel / Flow' },
  { id: 'cl5-pod', label: 'Class 5/6 (ji-/ma-) · Pod / Container' },
  { id: 'cl7-tool', label: 'Class 7/8 (ki-/vi-) · Executable Tool / Primitive' },
  { id: 'cl9-gate', label: 'Class 9/10 (n-/n-) · Gate / Signal' },
  { id: 'cl11-knowledge', label: 'Class 11 (u-) · Knowledge / Mission' },
  { id: 'cl15-process', label: 'Class 15 (ku-) · Process / Build' },
  { id: 'cl16-space', label: 'Class 16 (pa-/ku-/mu-) · Space Address' },
];

function project3d(
  coords: [number, number, number],
  yawDeg: number,
  pitchDeg: number,
  scale = 128,
  cx = 190,
  cy = 165
): { x: number; y: number; z: number } {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const [x0, y0, z0] = coords;
  // Rotate around Y (yaw)
  const x1 = x0 * Math.cos(yaw) + z0 * Math.sin(yaw);
  const z1 = -x0 * Math.sin(yaw) + z0 * Math.cos(yaw);
  // Rotate around X (pitch)
  const y2 = y0 * Math.cos(pitch) - z1 * Math.sin(pitch);
  const z2 = y0 * Math.sin(pitch) + z1 * Math.cos(pitch);
  const perspective = 2.8 / (2.8 - z2 * 0.6);
  return {
    x: cx + x1 * scale * perspective,
    y: cy - y2 * scale * perspective,
    z: z2,
  };
}

export function MorphologicalRegistrationView({
  activeWorkspaceId,
  adminToken,
  pieces,
  onApplyConstitutedFiles,
  onGoToAssembler,
  onGoToSettings,
}: MorphologicalRegistrationViewProps) {
  const [activeTab, setActiveTab] = useState<'register' | 'morphology' | 'dual' | 'constitute'>(
    'register'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [stateData, setStateData] = useState<MorphologyStatePayload | null>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [selectedFormationId, setSelectedFormationId] = useState<string>('');

  // Registration form
  const [regName, setRegName] = useState('');
  const [regBirthDate, setRegBirthDate] = useState('1991-08-19');
  const [regBirthTime, setRegBirthTime] = useState('09:42');
  const [regBirthLocation, setRegBirthLocation] = useState('Chicago, US');
  const [regProfile, setRegProfile] = useState('');
  const [regExplicitGates, setRegExplicitGates] = useState('');
  const [registering, setRegistering] = useState(false);

  // New custom constituent form
  const [newConstName, setNewConstName] = useState('');
  const [newConstKind, setNewConstKind] = useState<ConstituentKind>('pod');
  const [newConstConcord, setNewConstConcord] = useState<BantuConcordClass>('cl5-pod');
  const [newConstGates, setNewConstGates] = useState('8, 33');
  const [addingConst, setAddingConst] = useState(false);

  // Bantu operation workbench
  const [opKind, setOpKind] = useState<MorphologicalOperationKind>('composition');
  const [primaryId, setPrimaryId] = useState('');
  const [secondaryId, setSecondaryId] = useState('');
  const [opExtension, setOpExtension] = useState<BantuVerbalExtension>('applicative');
  const [opTargetConcord, setOpTargetConcord] = useState<BantuConcordClass>('cl7-tool');
  const [opPropKey, setOpPropKey] = useState('domain_role');
  const [opPropVal, setOpPropVal] = useState('operational-bridge');
  const [opExtractSym, setOpExtractSym] = useState('');
  const [runningOp, setRunningOp] = useState(false);
  const [lastOpLog, setLastOpLog] = useState<string | null>(null);
  const [constituentSearch, setConstituentSearch] = useState('');

  // Dual geometry viewer state
  const [activeDualLevelIdx, setActiveDualLevelIdx] = useState(0);
  const [yawDeg, setYawDeg] = useState(28);
  const [pitchDeg, setPitchDeg] = useState(18);
  const [selectedDualElem, setSelectedDualElem] = useState<DualPolyhedronElement | null>(null);
  const [sstFilter, setSstFilter] = useState<'ALL' | SemanticSpacetimeRelation>('ALL');
  const [steppingDual, setSteppingDual] = useState(false);

  // Mission constitution state
  const [missionText, setMissionText] = useState(
    'Coordinate workspace modules, repair primitives, and peer pods into an executable adaptive studio relative to my Space position.'
  );
  const [maxRounds, setMaxRounds] = useState(3);
  const [dualDepth, setDualDepth] = useState(3);
  const [verifyInSandbox, setVerifyInSandbox] = useState(true);
  const [constituting, setConstituting] = useState(false);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminToken) h.Authorization = `Bearer ${adminToken}`;
    return h;
  }, [adminToken]);

  const loadState = useCallback(
    async (preferredSubjectId?: string) => {
      if (!adminToken) return;
      setLoading(true);
      try {
        const q = new URLSearchParams({ workspaceId: activeWorkspaceId });
        const subjToUse = preferredSubjectId || selectedSubjectId;
        if (subjToUse) q.set('subjectId', subjToUse);
        const res = await fetch(`/api/morphology/state?${q.toString()}`, {
          headers: authHeaders(),
        });
        if (!res.ok) return;
        const data = (await res.json()) as MorphologyStatePayload;
        setStateData(data);
        if (!selectedSubjectId && data.subjects.length > 0) {
          setSelectedSubjectId(data.subjects[0].id);
        }
        if (!selectedFormationId && data.formations.length > 0) {
          setSelectedFormationId(data.formations[0].id);
        }
        if (!primaryId && data.constituents.length > 0) {
          setPrimaryId(data.constituents[0].id);
        }
        if (!secondaryId && data.constituents.length > 1) {
          setSecondaryId(data.constituents[1].id);
        }
      } catch {
        // non-fatal
      } finally {
        setLoading(false);
      }
    },
    [activeWorkspaceId, adminToken, authHeaders, primaryId, secondaryId, selectedFormationId, selectedSubjectId]
  );

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const activeSubject = useMemo(
    () =>
      stateData?.subjects.find((s) => s.id === selectedSubjectId) ||
      stateData?.subjects[0] ||
      null,
    [stateData, selectedSubjectId]
  );

  const activeFormation = useMemo(
    () =>
      stateData?.formations.find((f) => f.id === selectedFormationId) ||
      stateData?.formations[0] ||
      null,
    [stateData, selectedFormationId]
  );

  const activeDualLevel: DualPolyhedronLevel | null = useMemo(() => {
    if (!activeFormation || activeFormation.dualHierarchy.length === 0) return null;
    const clamped = Math.min(activeDualLevelIdx, activeFormation.dualHierarchy.length - 1);
    return activeFormation.dualHierarchy[clamped] || activeFormation.dualHierarchy[0];
  }, [activeFormation, activeDualLevelIdx]);

  const filteredConstituents = useMemo(() => {
    const list = stateData?.constituents || [];
    const q = constituentSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.kind.toLowerCase().includes(q) ||
        c.rootConcord.toLowerCase().includes(q) ||
        c.ontologicalAddress.toLowerCase().includes(q)
    );
  }, [stateData, constituentSearch]);

  const handleRegisterSubject = async () => {
    if (!adminToken) {
      setError('Workspace access token is required. Open Settings & MCP to authenticate.');
      return;
    }
    const name = regName.trim() || 'Primary Subject';
    setRegistering(true);
    setError(null);
    setNotice(null);
    try {
      const explicitGates = regExplicitGates
        .split(/[,\s]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 64)
        .map((gate, idx) => ({
          gate: Math.floor(gate),
          line: (idx % 6) + 1,
          polarity: idx % 2 === 0 ? ('personality' as const) : ('design' as const),
        }));

      const res = await fetch('/api/morphology/subjects', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          displayName: name,
          birthDate: regBirthDate.trim() || undefined,
          birthTime: regBirthTime.trim() || undefined,
          birthLocation: regBirthLocation.trim() || undefined,
          explicitProfile: regProfile.trim() || undefined,
          explicitGates: explicitGates.length > 0 ? explicitGates : undefined,
        }),
      });
      const data = (await res.json()) as { subject?: SubjectSpaceRegistration; error?: string };
      if (!res.ok || !data.subject) throw new Error(data.error || 'Registration failed.');
      setSelectedSubjectId(data.subject.id);
      setRegName('');
      setNotice(
        `Registered ${data.subject.displayName} in Space (Position 5) · ${data.subject.chart.type} (${data.subject.chart.profile}) with ${data.subject.chart.channels.length} active channel(s).`
      );
      await loadState(data.subject.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register subject.');
    } finally {
      setRegistering(false);
    }
  };

  const handleDeleteSubject = async (subjectId: string) => {
    if (!adminToken) return;
    setError(null);
    try {
      const res = await fetch(`/api/morphology/subjects/${encodeURIComponent(subjectId)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error('Unable to remove subject registration.');
      if (selectedSubjectId === subjectId) setSelectedSubjectId('');
      setNotice('Removed subject registration cleanly.');
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove subject.');
    }
  };

  const handleToggleAgencySetting = async (patch: {
    allowIndirectComposition?: boolean;
    requireHumanApprovalForExternalMount?: boolean;
    excludedConstituentIds?: string[];
  }) => {
    if (!activeSubject || !adminToken) return;
    setError(null);
    try {
      const res = await fetch(
        `/api/morphology/subjects/${encodeURIComponent(activeSubject.id)}/agency`,
        {
          method: 'PATCH',
          headers: authHeaders(),
          body: JSON.stringify(patch),
        }
      );
      if (!res.ok) throw new Error('Unable to update human agency policy.');
      setNotice('Updated human agency policy for Space position.');
      await loadState(activeSubject.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update policy.');
    }
  };

  const handleAddConstituent = async () => {
    if (!adminToken || !newConstName.trim()) return;
    setAddingConst(true);
    setError(null);
    try {
      const gates = newConstGates
        .split(/[,\s]+/)
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 64);
      const res = await fetch('/api/morphology/constituents', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          name: newConstName.trim(),
          kind: newConstKind,
          rootConcord: newConstConcord,
          gates: gates.length > 0 ? gates : undefined,
        }),
      });
      const data = (await res.json()) as { constituent?: MorphologicalConstituent; error?: string };
      if (!res.ok || !data.constituent) throw new Error(data.error || 'Failed to add constituent.');
      setNewConstName('');
      setPrimaryId(data.constituent.id);
      setNotice(`Registered constituent "${data.constituent.name}" at ${data.constituent.ontologicalAddress}.`);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register constituent.');
    } finally {
      setAddingConst(false);
    }
  };

  const handleRunOperation = async () => {
    if (!adminToken || !primaryId) return;
    const opMeta = OPERATIONS.find((o) => o.id === opKind);
    if (opMeta?.needsSecondary && !secondaryId) {
      setError('Select a secondary constituent for this operation.');
      return;
    }
    setRunningOp(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/morphology/operate', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          operation: opKind,
          primaryId,
          secondaryId: opMeta?.needsSecondary ? secondaryId : undefined,
          subjectId: activeSubject?.id,
          workspaceId: activeWorkspaceId,
          extension: opKind === 'extension' ? opExtension : undefined,
          targetConcord:
            opKind === 'transformation' || opKind === 'addition' || opKind === 'deletion'
              ? opTargetConcord
              : undefined,
          propertyKey: opKind === 'addition' || opKind === 'deletion' ? opPropKey : undefined,
          propertyValue: opKind === 'addition' ? opPropVal : undefined,
          extractSymbol: opKind === 'extraction' ? opExtractSym || undefined : undefined,
        }),
      });
      const data = (await res.json()) as {
        result?: MorphologicalConstituent;
        operationLog?: string;
        error?: string;
      };
      if (!res.ok || !data.result) throw new Error(data.error || 'Operation failed.');
      setLastOpLog(data.operationLog || `Applied ${opKind} cleanly.`);
      setPrimaryId(data.result.id);
      setNotice(data.operationLog || `Completed ${opKind}.`);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Morphological operation failed.');
    } finally {
      setRunningOp(false);
    }
  };

  const handleConstituteApp = async () => {
    if (!adminToken) {
      setError('Workspace access token is required. Open Settings & MCP.');
      return;
    }
    if (!activeSubject) {
      setError('Register or select a Human Subject in Space (Position 5) first.');
      setActiveTab('register');
      return;
    }
    setConstituting(true);
    setError(null);
    setNotice(null);
    try {
      const workspaceFilesOverride: SolverFile[] = pieces
        .filter((p) => p.included || p.role !== 'metadata')
        .map((p) => ({
          path: p.normalizedPath || p.name,
          content: p.content || '',
          pieceId: p.id,
        }));

      const res = await fetch('/api/morphology/constitute', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          subjectId: activeSubject.id,
          mission: missionText.trim(),
          workspaceId: activeWorkspaceId,
          workspaceFilesOverride: workspaceFilesOverride.length > 0 ? workspaceFilesOverride : undefined,
          maxRounds,
          dualDepth,
          verifyInSandbox,
        }),
      });
      const data = (await res.json()) as {
        formation?: ConstitutedFormationReport;
        error?: string;
      };
      if (!res.ok || !data.formation) throw new Error(data.error || 'Constitution failed.');
      setSelectedFormationId(data.formation.id);
      setActiveDualLevelIdx(0);
      setSelectedDualElem(null);
      setNotice(
        `Constituted "${data.formation.constitutedAppName}" with ${data.formation.directBindingsCount} direct and ${data.formation.indirectBindingsCount} indirect hops across ${data.formation.dualHierarchy.length} dual levels.`
      );
      await loadState(activeSubject.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Constitution failed.');
    } finally {
      setConstituting(false);
    }
  };

  const handleStepDualRecursion = async () => {
    if (!activeFormation || !adminToken) return;
    setSteppingDual(true);
    setError(null);
    try {
      const res = await fetch('/api/morphology/dual-step', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ formationId: activeFormation.id }),
      });
      const data = (await res.json()) as {
        formation?: ConstitutedFormationReport;
        newLevel?: DualPolyhedronLevel;
        error?: string;
      };
      if (!res.ok || !data.newLevel) throw new Error(data.error || 'Dual step failed.');
      setNotice(
        `Lifted formation to Level ${data.newLevel.level} (${data.newLevel.geometry}: ${data.newLevel.vertexCount}V / ${data.newLevel.edgeCount}E / ${data.newLevel.faceCount}F).`
      );
      await loadState();
      setActiveDualLevelIdx(data.newLevel.level);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dual transform failed.');
    } finally {
      setSteppingDual(false);
    }
  };

  const handleToggleConstituentAgency = async (constituentId: string) => {
    if (!activeSubject) return;
    const current = new Set(activeSubject.agencyPolicy.excludedConstituentIds);
    if (current.has(constituentId)) current.delete(constituentId);
    else current.add(constituentId);
    await handleToggleAgencySetting({ excludedConstituentIds: Array.from(current) });
  };

  const projectedDual = useMemo(() => {
    if (!activeDualLevel) return null;
    const verts = activeDualLevel.vertices.map((v) => ({
      elem: v,
      p: project3d(v.coords3d, yawDeg, pitchDeg),
    }));
    const faces = activeDualLevel.faces.map((f) => ({
      elem: f,
      p: project3d(f.coords3d, yawDeg, pitchDeg),
    }));
    const edges = activeDualLevel.edges.map((e) => ({
      edge: e,
      a: verts[e.fromIndex]?.p,
      b: verts[e.toIndex]?.p,
    }));
    return { verts, faces, edges };
  }, [activeDualLevel, yawDeg, pitchDeg]);

  const filteredSstLinks = useMemo(() => {
    const links = activeFormation?.sstLinks || [];
    if (sstFilter === 'ALL') return links;
    return links.filter((l) => l.relation === sstFilter);
  }, [activeFormation, sstFilter]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Subject-Relative Registration &amp; Morphological Assembly
          </h1>
          <p className="text-sm text-slate-600 max-w-3xl">
            Anchor a human in Space (Position 5) via Human Design charts, organize live Autoassembler
            constituents through Bantu morphology and Semantic SpaceTime, and constitute executable
            applications across reciprocal dodecahedron-icosahedron dual levels without a central
            controller or mandatory LLM.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadState()}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Refresh Mesh
          </button>
          {!adminToken && (
            <button
              type="button"
              onClick={onGoToSettings}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Authenticate in Settings
            </button>
          )}
        </div>
      </div>

      {/* Notices & Errors */}
      {error && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary Metrics Strip (Single-Elevation, Zero Pill Clutter, Tabular Figures) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs text-slate-500">Registered Subjects (Space)</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
            {stateData?.subjects.length ?? 0}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 truncate">
            {activeSubject ? `${activeSubject.displayName} · ${activeSubject.chart.type}` : 'None registered yet'}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs text-slate-500">Live System Constituents</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
            {stateData?.constituents.length ?? 0}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Workspace · Primitives · Memory · Pods · Gates
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs text-slate-500">Constituted Formations</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
            {stateData?.formations.length ?? 0}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {activeFormation
              ? `${activeFormation.directBindingsCount} direct · ${activeFormation.indirectBindingsCount} indirect hops`
              : 'Ready to constitute'}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs text-slate-500">Dual Polyhedral Depth</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
            {activeFormation ? activeFormation.dualHierarchy.length : 0}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Dodecahedron (12F/20V) ↔ Icosahedron (20F/12V)
          </div>
        </div>
      </div>

      {/* Primary Interactive Segmented Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1" role="tablist">
        {(
          [
            { id: 'register', label: '01. Subject Space (Pos 5)' },
            { id: 'morphology', label: '02. Bantu Morphology' },
            { id: 'dual', label: '03. Dual Geometry & SST' },
            { id: 'constitute', label: '04. Mission Constitution' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-[38px] rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Subject-Relative Registration (Human Design + Space Position 5) */}
      {activeTab === 'register' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Registration Form */}
          <section className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Register Human in Space (Position 5)
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Establish an individual human&apos;s positional coordinates from their Human Design
                chart. Enter birth coordinates or specify explicit Gate numbers (1–64).
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Human Display Name
                </label>
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="e.g. Alexis McMillion"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Birth Date
                  </label>
                  <input
                    type="date"
                    value={regBirthDate}
                    onChange={(e) => setRegBirthDate(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Birth Time
                  </label>
                  <input
                    type="time"
                    value={regBirthTime}
                    onChange={(e) => setRegBirthTime(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Birth Location
                  </label>
                  <input
                    type="text"
                    value={regBirthLocation}
                    onChange={(e) => setRegBirthLocation(e.target.value)}
                    placeholder="City, Country"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Profile Override (optional)
                  </label>
                  <input
                    type="text"
                    value={regProfile}
                    onChange={(e) => setRegProfile(e.target.value)}
                    placeholder="e.g. 4/6 or 1/3"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Explicit Human Design Gates (optional, comma-separated 1–64)
                </label>
                <input
                  type="text"
                  value={regExplicitGates}
                  onChange={(e) => setRegExplicitGates(e.target.value)}
                  placeholder="Leave blank to derive from chart, or e.g. 1, 8, 13, 33, 20, 34, 57"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleRegisterSubject}
                disabled={registering || !adminToken}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {registering ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Compass className="h-4 w-4" />
                )}
                Register Subject in Space
              </button>
            </div>
          </section>

          {/* Registered Subjects & Active Subject 5-Position Positional Map */}
          <section className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Active Subject Positional Configuration
                </h2>
                <p className="text-xs text-slate-500">
                  The human occupies Space (Position 5). Dimensions 1–4 organize their operational
                  expression relative to this anchor.
                </p>
              </div>
              {(stateData?.subjects.length ?? 0) > 1 && (
                <select
                  value={activeSubject?.id || ''}
                  onChange={(e) => setSelectedSubjectId(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                >
                  {stateData!.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName} ({s.chart.type} · {s.chart.profile})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {!activeSubject ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-800">
                  No human subject registered yet.
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Register a subject on the left to compute their Human Design positional coordinates,
                  active channels, Ontological Address, and 4-dimensional orientation.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Position 5: Subject Space Header */}
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500">
                        Position 5 · Space Anchor · Bantu Class 1/2 (m-/wa-)
                      </div>
                      <h3 className="text-lg font-bold text-slate-900">
                        {activeSubject.displayName}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSubject(activeSubject.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-red-300 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                  <div className="font-mono text-xs text-blue-800 break-all">
                    {activeSubject.ontologicalAddress}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                    <span className="font-medium text-slate-900">{activeSubject.chart.type}</span>
                    <span aria-hidden="true">·</span>
                    <span>Authority: {activeSubject.chart.authority}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Profile {activeSubject.chart.profile}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeSubject.chart.definition} Definition</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeSubject.chart.incarnationCross}</span>
                  </div>
                </div>

                {/* Defined Centers & Active Channels */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 border-t border-slate-100 pt-4">
                  <div>
                    <div className="text-xs font-semibold text-slate-800 mb-1.5">
                      Defined Centers ({activeSubject.chart.definedCenters.length}/9)
                    </div>
                    <p className="text-xs text-slate-600">
                      {activeSubject.chart.definedCenters.length > 0
                        ? activeSubject.chart.definedCenters.join(' · ')
                        : 'All 9 centers open (Lunar Reflector sampling)'}
                    </p>
                    <div className="mt-2 text-xs font-semibold text-slate-800 mb-1">
                      Active Gates ({activeSubject.chart.activeGates.length})
                    </div>
                    <p className="font-mono text-xs tabular-nums text-slate-600">
                      {activeSubject.chart.activeGates.join(', ')}
                    </p>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-800 mb-1.5">
                      Active Harmonic Channels ({activeSubject.chart.channels.length})
                    </div>
                    {activeSubject.chart.channels.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No completed internal channels — bridges form dynamically with external
                        harmonic peers.
                      </p>
                    ) : (
                      <ul className="space-y-1 text-xs text-slate-600">
                        {activeSubject.chart.channels.map((ch) => (
                          <li key={ch.id} className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-800">
                              <span className="font-mono tabular-nums">{ch.id}</span> · {ch.name}
                            </span>
                            <span className="text-slate-500">{ch.circuit}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {/* 4 Contributing Dimensions Oriented Relative to Space (Position 5) */}
                <div className="border-t border-slate-100 pt-4 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-800">
                    Four Contributing Dimensions Organized Relative to {activeSubject.displayName}
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                    {activeSubject.dimensionalProjections.map((dim) => (
                      <div key={dim.axis} className="px-3.5 py-2.5 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900">
                            {dim.label}
                          </div>
                          <div className="text-xs text-slate-600">{dim.orientationSummary}</div>
                        </div>
                        <div className="font-mono text-xs tabular-nums text-slate-700 shrink-0">
                          {dim.concordClass} · {(dim.weight * 100).toFixed(0)}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Human Agency Controls */}
                <div className="border-t border-slate-100 pt-4 flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeSubject.agencyPolicy.allowIndirectComposition}
                      onChange={(e) =>
                        void handleToggleAgencySetting({
                          allowIndirectComposition: e.target.checked,
                        })
                      }
                      className="rounded border-slate-300"
                    />
                    Allow indirect multi-hop composition across acquired properties
                  </label>
                  <button
                    type="button"
                    onClick={() => setActiveTab('constitute')}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                  >
                    Proceed to Mission Constitution
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Bantu Morphological Workbench */}
      {activeTab === 'morphology' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Morphological Operation Executor + Add Custom Constituent */}
          <section className="lg:col-span-5 space-y-5">
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3.5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Bantu Morphological Operator
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Apply positional agreement, transitive composition, root extraction, verbal
                  extensions, inheritance, affix addition/deletion, or concord transformation on
                  live constituents.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Morphological Operation
                </label>
                <select
                  value={opKind}
                  onChange={(e) => setOpKind(e.target.value as MorphologicalOperationKind)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {OPERATIONS.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Primary Constituent
                </label>
                <select
                  value={primaryId}
                  onChange={(e) => setPrimaryId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                >
                  {(stateData?.constituents || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} [{c.rootConcord} · G:{c.gates.join(',')}]
                    </option>
                  ))}
                </select>
              </div>

              {OPERATIONS.find((o) => o.id === opKind)?.needsSecondary && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Secondary / Partner Constituent
                  </label>
                  <select
                    value={secondaryId}
                    onChange={(e) => setSecondaryId(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  >
                    {(stateData?.constituents || []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} [{c.rootConcord} · G:{c.gates.join(',')}]
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {opKind === 'extension' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bantu Verbal Extension
                  </label>
                  <select
                    value={opExtension}
                    onChange={(e) => setOpExtension(e.target.value as BantuVerbalExtension)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {EXTENSIONS.map((ext) => (
                      <option key={ext.id} value={ext.id}>
                        {ext.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(opKind === 'transformation' || opKind === 'addition' || opKind === 'deletion') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Target Concord Class
                  </label>
                  <select
                    value={opTargetConcord}
                    onChange={(e) => setOpTargetConcord(e.target.value as BantuConcordClass)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  >
                    {CONCORD_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(opKind === 'addition' || opKind === 'deletion') && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Property Key
                    </label>
                    <input
                      type="text"
                      value={opPropKey}
                      onChange={(e) => setOpPropKey(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono text-slate-900"
                    />
                  </div>
                  {opKind === 'addition' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Property Value
                      </label>
                      <input
                        type="text"
                        value={opPropVal}
                        onChange={(e) => setOpPropVal(e.target.value)}
                        className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono text-slate-900"
                      />
                    </div>
                  )}
                </div>
              )}

              {opKind === 'extraction' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Symbol / Stem to Extract (optional)
                  </label>
                  <input
                    type="text"
                    value={opExtractSym}
                    onChange={(e) => setOpExtractSym(e.target.value)}
                    placeholder="Defaults to primary exported symbol"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={handleRunOperation}
                disabled={runningOp || !primaryId}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {runningOp ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitMerge className="h-4 w-4" />}
                Apply Operation
              </button>

              {lastOpLog && (
                <div className="rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">
                  {lastOpLog}
                </div>
              )}
            </div>

            {/* Register New Constituent */}
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Add Constituent to Mesh
              </h3>
              <input
                type="text"
                value={newConstName}
                onChange={(e) => setNewConstName(e.target.value)}
                placeholder="e.g. Research Pod Alpha or Gate 8 Bridge"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newConstKind}
                  onChange={(e) => setNewConstKind(e.target.value as ConstituentKind)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
                >
                  <option value="pod">Pod</option>
                  <option value="tool">Tool</option>
                  <option value="knowledge">Knowledge</option>
                  <option value="application">Application</option>
                  <option value="executable">Executable</option>
                  <option value="gate">Gate</option>
                  <option value="human">Person</option>
                </select>
                <select
                  value={newConstConcord}
                  onChange={(e) => setNewConstConcord(e.target.value as BantuConcordClass)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
                >
                  {CONCORD_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={newConstGates}
                onChange={(e) => setNewConstGates(e.target.value)}
                placeholder="Positional Gates (e.g. 8, 33)"
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs font-mono text-slate-900"
              />
              <button
                type="button"
                onClick={handleAddConstituent}
                disabled={addingConst || !newConstName.trim()}
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Register Constituent
              </button>
            </div>
          </section>

          {/* Right: Live Addressable Constituent Ledger */}
          <section className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Addressable System Constituents ({filteredConstituents.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Harvested live from Autoassembler workspaces, native primitives, verified memory,
                  agent pods, and Human Design Gates.
                </p>
              </div>
              <input
                type="search"
                value={constituentSearch}
                onChange={(e) => setConstituentSearch(e.target.value)}
                placeholder="Filter by name, concord, address..."
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-800 w-full sm:w-56"
              />
            </div>

            <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto border-t border-slate-100">
              {filteredConstituents.map((c) => (
                <div key={c.id} className="py-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">{c.name}</div>
                      <div className="font-mono text-[11px] text-slate-500 break-all">
                        {c.ontologicalAddress}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPrimaryId(c.id)}
                      className="text-xs font-medium text-blue-700 hover:underline shrink-0"
                    >
                      Select
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                    <span>{c.kind}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{c.rootConcord}</span>
                    <span aria-hidden="true">·</span>
                    <span>Axis: {c.axis}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Gates: {c.gates.join(', ')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Lineage: {c.constituentLineageIds.length}</span>
                  </div>
                  {c.acquiredConcords.length > 0 && (
                    <div className="text-xs text-teal-800">
                      Acquired Concords:{' '}
                      <span className="font-mono">{c.acquiredConcords.join(', ')}</span>
                    </div>
                  )}
                  {c.extensions.length > 0 && (
                    <div className="text-xs text-slate-600">
                      Verbal Extensions:{' '}
                      <span className="font-mono">
                        {c.extensions.map((e) => `${e} (${stateData?.bantuExtensions[e]?.suffix || ''})`).join(' · ')}
                      </span>
                    </div>
                  )}
                  {c.acquiredProperties.length > 0 && (
                    <div className="text-xs text-slate-600">
                      Carried Properties ({c.acquiredProperties.length}):{' '}
                      {c.acquiredProperties
                        .slice(-3)
                        .map((p) => `${p.key} [hop ${p.hopDepth} via ${p.viaPosition}]`)
                        .join(' / ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: Reciprocal Dodecahedron <-> Icosahedron Dual Geometry & Semantic SpaceTime */}
      {activeTab === 'dual' && (
        <div className="space-y-6">
          {!activeFormation || !activeDualLevel ? (
            <div className="rounded-lg border border-slate-200 bg-white p-10 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900">
                No dual polyhedral formation constituted yet.
              </p>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Run Mission Constitution to project active constituents into a reciprocal
                Dodecahedron (12 faces / 20 vertices) and Icosahedron (20 faces / 12 vertices)
                hierarchy with Semantic SpaceTime links.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('constitute')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Open Mission Constitution
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Interactive 3D-Projected SVG Dual Polyhedron */}
              <section className="lg:col-span-6 rounded-lg border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Level {activeDualLevel.level} ·{' '}
                      {activeDualLevel.geometry === 'dodecahedron' ? 'Dodecahedron' : 'Icosahedron'}
                    </h2>
                    <div className="font-mono text-xs tabular-nums text-slate-500">
                      V={activeDualLevel.vertexCount} · E={activeDualLevel.edgeCount} · F=
                      {activeDualLevel.faceCount} · Euler (V−E+F)=
                      {activeDualLevel.eulerCharacteristic}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleStepDualRecursion}
                    disabled={steppingDual}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                  >
                    {steppingDual ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Layers className="h-3.5 w-3.5" />
                    )}
                    Lift Dual Level
                  </button>
                </div>

                {/* Recursive Level Selector */}
                <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
                  {activeFormation.dualHierarchy.map((lvl, idx) => (
                    <button
                      key={lvl.levelId}
                      type="button"
                      onClick={() => {
                        setActiveDualLevelIdx(idx);
                        setSelectedDualElem(null);
                      }}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                        idx === activeDualLevelIdx
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      L{lvl.level} {lvl.geometry === 'dodecahedron' ? 'Dodeca' : 'Icosa'}
                    </button>
                  ))}
                </div>

                {/* SVG Viewport */}
                {projectedDual && (
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-2">
                    <svg
                      viewBox="0 0 380 330"
                      className="w-full h-[310px] select-none"
                      role="img"
                      aria-label={`Level ${activeDualLevel.level} ${activeDualLevel.geometry} dual projection`}
                    >
                      {/* Edges (30 reciprocal SST bridges) */}
                      {projectedDual.edges.map((item, idx) => {
                        if (!item.a || !item.b) return null;
                        const depthOpacity = 0.25 + ((item.a.z + item.b.z + 2) / 4) * 0.65;
                        return (
                          <line
                            key={idx}
                            x1={item.a.x}
                            y1={item.a.y}
                            x2={item.b.x}
                            y2={item.b.y}
                            stroke="#334155"
                            strokeOpacity={depthOpacity}
                            strokeWidth={1.3}
                          />
                        );
                      })}
                      {/* Face Centers (Reciprocal Dual Partner Anchors) */}
                      {projectedDual.faces.map(({ elem, p }) => {
                        const isSelected =
                          selectedDualElem?.ontologicalAddress === elem.ontologicalAddress;
                        return (
                          <g
                            key={`f-${elem.index}`}
                            onClick={() => setSelectedDualElem(elem)}
                            className="cursor-pointer"
                          >
                            <rect
                              x={p.x - 4}
                              y={p.y - 4}
                              width={8}
                              height={8}
                              rx={1.5}
                              fill={isSelected ? '#1d4ed8' : '#0f766e'}
                              fillOpacity={0.35 + ((p.z + 1) / 2) * 0.6}
                              stroke="#ffffff"
                              strokeWidth={1}
                            />
                          </g>
                        );
                      })}
                      {/* Vertices (Addressable Constituents / Encapsulated Child Configurations) */}
                      {projectedDual.verts.map(({ elem, p }) => {
                        const isSelected =
                          selectedDualElem?.ontologicalAddress === elem.ontologicalAddress;
                        return (
                          <g
                            key={`v-${elem.index}`}
                            onClick={() => setSelectedDualElem(elem)}
                            className="cursor-pointer"
                          >
                            <circle
                              cx={p.x}
                              cy={p.y}
                              r={isSelected ? 7.5 : 5.5}
                              fill={isSelected ? '#1d4ed8' : '#0f172a'}
                              fillOpacity={0.45 + ((p.z + 1) / 2) * 0.55}
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}

                {/* Rotation Controls */}
                <div className="grid grid-cols-2 gap-4 text-xs text-slate-600">
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Yaw Rotation</span>
                      <span className="font-mono tabular-nums">{yawDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={yawDeg}
                      onChange={(e) => setYawDeg(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Pitch Tilt</span>
                      <span className="font-mono tabular-nums">{pitchDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={-90}
                      max={90}
                      value={pitchDeg}
                      onChange={(e) => setPitchDeg(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                </div>

                <p className="text-xs text-slate-600">{activeDualLevel.summary}</p>
              </section>

              {/* Right: Selected Element Inspector + Semantic SpaceTime Link Ledger */}
              <section className="lg:col-span-6 space-y-5">
                <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Selected Dual Element &amp; Preserved Lineage
                  </h3>
                  {!selectedDualElem ? (
                    <p className="text-xs text-slate-500">
                      Click any dark vertex circle or teal face square in the polyhedron to inspect
                      its Ontological Address, dual partner bijection, and encapsulated constituents.
                    </p>
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      <div className="font-semibold text-slate-900">
                        {selectedDualElem.label} ({selectedDualElem.role} #{selectedDualElem.index + 1})
                      </div>
                      <div className="font-mono text-blue-800 break-all">
                        {selectedDualElem.ontologicalAddress}
                      </div>
                      <div className="text-slate-600">
                        Axis: {selectedDualElem.axis} · Dual Partner Index:{' '}
                        <span className="font-mono tabular-nums">#{selectedDualElem.dualPartnerIndex + 1}</span> ·
                        Preserved Constituents:{' '}
                        <span className="font-mono tabular-nums">{selectedDualElem.preservedLineageCount}</span>
                      </div>
                      {selectedDualElem.encapsulatedChildLevelId && (
                        <div className="text-teal-800">
                          Encapsulates Child Level:{' '}
                          <span className="font-mono">{selectedDualElem.encapsulatedChildLevelId}</span>
                        </div>
                      )}
                      {selectedDualElem.constituentIds.length > 0 && (
                        <div className="font-mono text-[11px] text-slate-600 break-all">
                          Constituent IDs: {selectedDualElem.constituentIds.join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Semantic SpaceTime Relational Ledger */}
                <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Semantic SpaceTime Links ({filteredSstLinks.length})
                    </h3>
                    <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
                      {(['ALL', 'CONTAINS', 'FOLLOWS', 'NEAR', 'EXPRESSES'] as const).map((rel) => (
                        <button
                          key={rel}
                          type="button"
                          onClick={() => setSstFilter(rel)}
                          className={`px-2 py-1 text-[11px] font-medium rounded ${
                            sstFilter === rel
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {rel}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
                    {filteredSstLinks.map((link) => (
                      <div key={link.id} className="py-2 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-900">
                            {link.relation}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">
                            Hop {link.hopDepth}
                          </span>
                        </div>
                        <div className="text-slate-700">{link.label}</div>
                        <div className="font-mono text-[11px] text-slate-500 truncate">
                          {link.fromAddress} → {link.toAddress}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Mission Constitution, Decentralized Hops & Sandbox Mounting */}
      {activeTab === 'constitute' && (
        <div className="space-y-6">
          {/* Mission Form */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Constitute Mission-Relative Application
                </h2>
                <p className="text-xs text-slate-600">
                  The mission establishes the purpose of composition. Constituents recognize peers
                  locally across multi-hop rounds without a central controller, then materialize
                  into executable TypeScript and HTML verified in the isolated sandbox.
                </p>
              </div>
              {activeSubject && (
                <div className="text-xs text-slate-600 shrink-0">
                  Subject Space: <span className="font-semibold text-slate-900">{activeSubject.displayName}</span>
                </div>
              )}
            </div>

            <textarea
              rows={3}
              value={missionText}
              onChange={(e) => setMissionText(e.target.value)}
              placeholder="Describe the mission purpose that organizes this composition..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5">
                  <span>Local Rounds</span>
                  <select
                    value={maxRounds}
                    onChange={(e) => setMaxRounds(Number(e.target.value))}
                    className="rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                  >
                    <option value={2}>2</option>
                    <option value={3}>3</option>
                    <option value={4}>4</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span>Dual Depth</span>
                  <select
                    value={dualDepth}
                    onChange={(e) => setDualDepth(Number(e.target.value))}
                    className="rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                  >
                    <option value={2}>2 (L0–L1)</option>
                    <option value={3}>3 (L0–L2)</option>
                    <option value={4}>4 (L0–L3)</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={verifyInSandbox}
                    onChange={(e) => setVerifyInSandbox(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Verify constituted code in isolated sandbox
                </label>
              </div>

              <button
                type="button"
                onClick={handleConstituteApp}
                disabled={constituting || !activeSubject || !missionText.trim()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-md bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
              >
                {constituting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                Constitute Application
              </button>
            </div>
          </section>

          {/* Latest Constituted Formation Report */}
          {activeFormation && (
            <div className="space-y-6">
              {/* Integrity & Sandbox Verification Proof */}
              <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="text-xs text-slate-500">
                      Constituted Formation · {activeFormation.id}
                    </div>
                    <h3 className="text-base font-bold text-slate-900">
                      {activeFormation.constitutedAppName}
                    </h3>
                    <div className="font-mono text-xs text-blue-800 break-all">
                      {activeFormation.missionAddress}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onApplyConstitutedFiles(
                          activeFormation.constitutedFiles,
                          `Load constituted app (${activeFormation.constitutedAppName})`
                        );
                        setNotice('Loaded constituted executable files into Studio Workspace (Undo supported).');
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                      Load into Studio Workspace
                    </button>
                    <button
                      type="button"
                      onClick={onGoToAssembler}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      Open Mesh Assembler
                    </button>
                  </div>
                </div>

                {/* Structural Integrity Checks */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
                  {(
                    [
                      ['Identity Preserved', activeFormation.integrityChecks.identityPreserved],
                      ['Differentiation Preserved', activeFormation.integrityChecks.differentiationPreserved],
                      ['Provenance Preserved', activeFormation.integrityChecks.provenancePreserved],
                      ['Indirect Multi-Hop Proven', activeFormation.integrityChecks.indirectCompositionProven],
                      ['Dual Euler V−E+F=2 Valid', activeFormation.integrityChecks.dualRecursionEulerValid],
                      ['Human Agency Active', activeFormation.integrityChecks.humanAgencyActive],
                    ] as const
                  ).map(([label, ok]) => (
                    <div key={label} className="flex items-center gap-2 py-1">
                      <ShieldCheck
                        className={`h-4 w-4 shrink-0 ${ok ? 'text-emerald-700' : 'text-amber-600'}`}
                      />
                      <span className="font-medium text-slate-800">{label}:</span>
                      <span className={ok ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                        {ok ? 'Verified' : 'Pending'}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Sandbox Proof Receipt */}
                {activeFormation.sandboxVerification && (
                  <div
                    className={`rounded-md border px-3.5 py-2.5 text-xs ${
                      activeFormation.sandboxVerification.ok
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    <div className="font-semibold">
                      Sandbox Verification ({activeFormation.sandboxVerification.runner}):{' '}
                      {activeFormation.sandboxVerification.ok ? 'PASSED' : 'FAILED'}
                    </div>
                    <div className="mt-0.5">{activeFormation.sandboxVerification.summary}</div>
                  </div>
                )}

                {/* Constituted Files List */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-800">
                    Constituted Executable Artifacts ({activeFormation.constitutedFiles.length} files)
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                    {activeFormation.constitutedFiles.map((f) => (
                      <div key={f.path} className="flex items-center justify-between px-3 py-2 text-xs">
                        <span className="font-mono font-medium text-slate-900">{f.path}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {f.content.length.toLocaleString()} bytes
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              {/* Decentralized Local Formation Trace (Direct + Indirect Hops) */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Decentralized Local Formation Trace ({activeFormation.hops.length} hops)
                    </h3>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {activeFormation.directBindingsCount} direct · {activeFormation.indirectBindingsCount} indirect
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto">
                    {activeFormation.hops.map((hop, idx) => (
                      <div key={idx} className="py-2.5 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            Round {hop.round} · {hop.constituentAName} ↔ {hop.constituentBName}
                          </span>
                          <span
                            className={`font-medium ${
                              hop.agreementType === 'acquired-indirect'
                                ? 'text-blue-700'
                                : 'text-slate-600'
                            }`}
                          >
                            {hop.agreementType === 'acquired-indirect'
                              ? 'Indirect (Acquired)'
                              : hop.agreementType === 'harmonic-gate'
                              ? 'Harmonic Gate'
                              : 'Direct Concord'}
                          </span>
                        </div>
                        <div className="text-slate-600">Bridge: {hop.bridgePosition}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          Transferred: {hop.propertyTransferred}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Human Agency Override Panel */}
                <section className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Human Agency Controls
                    </h3>
                    {activeSubject && activeSubject.agencyPolicy.excludedConstituentIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleToggleAgencySetting({ excludedConstituentIds: [] })}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore All
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Exclude or reinstate any constituent before re-constituting. Identity and
                    lineage remain intact.
                  </p>
                  <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                    {(stateData?.constituents || []).slice(0, 18).map((c) => {
                      const excluded =
                        activeSubject?.agencyPolicy.excludedConstituentIds.includes(c.id) ?? false;
                      return (
                        <div key={c.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                          <div className="min-w-0">
                            <div
                              className={`font-medium truncate ${
                                excluded ? 'text-slate-400 line-through' : 'text-slate-800'
                              }`}
                            >
                              {c.name}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {c.rootConcord} · {c.axis}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleConstituentAgency(c.id)}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium shrink-0 ${
                              excluded
                                ? 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                                : 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                            }`}
                          >
                            {excluded ? 'Excluded' : 'Included'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
