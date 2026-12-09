import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Cpu,
  Layers,
  ListChecks,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  AgentCredentialSummary,
  DutyActionKind,
  EngineRuntimeMode,
  MeshPiece,
  MissionPlan,
  PlannedDuty,
  PlannerAssigneeType,
  PlannerRole,
  PlannerRoleKind,
  SolverFile,
} from '../types/automind';

interface PlannerViewProps {
  appName: string;
  pieces: MeshPiece[];
  runtimeMode: EngineRuntimeMode;
  adminToken: string | null;
  activeWorkspaceId: string;
  onChangeRuntimeMode: (mode: EngineRuntimeMode) => void;
  onApplyUpdatedFiles: (files: SolverFile[], summary: string) => void;
  onGoToAssembler: () => void;
  onGoToSettings: () => void;
  onGoToLocator: () => void;
}

const GOAL_PRESETS = [
  {
    label: 'Pre-Assembly Full Prep',
    goal: 'Inspect the project, translate any non-English docs or UI strings, repair compile/test issues, and verify everything in the sandbox before Mesh Assembly.',
  },
  {
    label: 'Step-by-Step App Blueprint',
    goal: 'Lay out the exact steps, roles, and verification checks needed to build and launch a clean self-hosted web application from start to finish.',
  },
  {
    label: 'Multi-Agent Outsourcing Flow',
    goal: 'Distribute architecture review, code repair, interface prep, and QA verification across external MCP agents and headless workers prior to assembly.',
  },
];

const ACTION_KIND_LABELS: Record<DutyActionKind, string> = {
  inspect: 'Inspect',
  translate: 'Translate',
  repair: 'Repair',
  test: 'Verify / Test',
  'assemble-prep': 'UI / Prep',
  custom: 'Step / Checklist',
};

const ROLE_KIND_OPTIONS: Array<{ value: PlannerRoleKind; label: string }> = [
  { value: 'architect', label: 'Architect' },
  { value: 'builder', label: 'Builder / Repair' },
  { value: 'translator', label: 'Translator' },
  { value: 'ui', label: 'Interface / UX' },
  { value: 'verifier', label: 'QA / Verifier' },
  { value: 'custom', label: 'Custom Role' },
];

function formatDutyStatus(status: PlannedDuty['status']): { label: string; className: string } {
  switch (status) {
    case 'verified':
      return { label: 'Verified', className: 'text-teal-700' };
    case 'dispatched':
      return { label: 'Outsourced', className: 'text-blue-700' };
    case 'in-progress':
      return { label: 'Running', className: 'text-amber-700' };
    case 'failed':
      return { label: 'Needs Attention', className: 'text-red-700' };
    default:
      return { label: 'Pending', className: 'text-slate-500' };
  }
}

function buildPlanMarkdown(plan: MissionPlan): string {
  const lines: string[] = [
    `# ${plan.title}`,
    '',
    `**Goal:** ${plan.goal}`,
    `**Readiness:** ${plan.assemblyReadiness.verifiedDuties}/${plan.assemblyReadiness.totalDuties} steps verified`,
    '',
    '## Roles',
    ...plan.roles.map((r) => `- **${r.name}** (${r.agentName}) — ${r.responsibilities}`),
    '',
    '## Ordered Steps & Duties',
    ...plan.duties.map((d) => {
      const check = d.status === 'verified' ? 'x' : ' ';
      const out = d.outputSummary ? `\n  - Result: ${d.outputSummary}` : '';
      return `${d.order}. [${check}] **${d.title}** — *${d.roleName} (${d.assigneeName})*\n   ${d.description}${out}`;
    }),
  ];
  return lines.join('\n');
}

export function PlannerView({
  appName,
  pieces,
  runtimeMode,
  adminToken,
  activeWorkspaceId,
  onChangeRuntimeMode,
  onApplyUpdatedFiles,
  onGoToAssembler,
  onGoToSettings,
  onGoToLocator,
}: PlannerViewProps) {
  const [goal, setGoal] = useState('');
  const [plan, setPlan] = useState<MissionPlan | null>(null);
  const [agents, setAgents] = useState<AgentCredentialSummary[]>([]);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runningDutyId, setRunningDutyId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);

  // Add role inline state
  const [showAddRole, setShowAddRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleKind, setNewRoleKind] = useState<PlannerRoleKind>('custom');
  const [newRoleResp, setNewRoleResp] = useState('');

  // Add step/duty inline state
  const [showAddDuty, setShowAddDuty] = useState(false);
  const [newDutyTitle, setNewDutyTitle] = useState('');
  const [newDutyDesc, setNewDutyDesc] = useState('');
  const [newDutyRoleId, setNewDutyRoleId] = useState('');
  const [newDutyAction, setNewDutyAction] = useState<DutyActionKind>('custom');

  const activeExternalAgents = useMemo(
    () => agents.filter((a) => !a.revoked && !a.isAdminPrincipal),
    [agents]
  );

  const solverFiles = useMemo<SolverFile[]>(
    () =>
      pieces
        .filter((p) => p.contentLoaded)
        .map((p) => ({
          path: p.normalizedPath || p.name,
          content: p.content,
        })),
    [pieces]
  );

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
    return headers;
  }, [adminToken]);

  const fetchPlanAndAgents = useCallback(async () => {
    if (!adminToken) return;
    setLoadingPlan(true);
    setError(null);
    try {
      const [planRes, agentsRes] = await Promise.all([
        fetch(`/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/plan`, {
          headers: authHeaders(),
        }),
        fetch('/api/mcp/agents', { headers: authHeaders() }),
      ]);

      if (planRes.ok) {
        const data = (await planRes.json()) as { plan: MissionPlan | null };
        setPlan(data.plan);
        if (data.plan && !goal.trim()) {
          setGoal(data.plan.goal);
        }
      }
      if (agentsRes.ok) {
        const data = (await agentsRes.json()) as { agents: AgentCredentialSummary[] };
        setAgents(Array.isArray(data.agents) ? data.agents : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace plan.');
    } finally {
      setLoadingPlan(false);
    }
  }, [activeWorkspaceId, adminToken, authHeaders, goal]);

  useEffect(() => {
    void fetchPlanAndAgents();
  }, [activeWorkspaceId, adminToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const syncWorkspaceIfNeeded = useCallback(async () => {
    if (!adminToken || solverFiles.length === 0) return;
    try {
      await fetch(`/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/sync`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          name: appName,
          files: solverFiles,
        }),
      });
    } catch {
      // Non-fatal; filesOverride is also sent on generate
    }
  }, [activeWorkspaceId, adminToken, appName, authHeaders, solverFiles]);

  const persistPlanUpdate = useCallback(
    async (updated: MissionPlan, successMessage?: string) => {
      if (!adminToken) return;
      setSaving(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/plan`,
          {
            method: 'PUT',
            headers: authHeaders(),
            body: JSON.stringify({ plan: updated }),
          }
        );
        const data = (await res.json()) as { plan?: MissionPlan; error?: string };
        if (!res.ok || !data.plan) {
          throw new Error(data.error || 'Could not save plan updates.');
        }
        setPlan(data.plan);
        if (successMessage) setNotice(successMessage);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save plan updates.');
      } finally {
        setSaving(false);
      }
    },
    [activeWorkspaceId, adminToken, authHeaders]
  );

  const handleGeneratePlan = async () => {
    const trimmed = goal.trim();
    if (!trimmed) {
      setError('Describe the goal or outcome you want to plan first.');
      return;
    }
    if (!adminToken) {
      setError('Workspace access token is required. Open Settings & MCP to sign in.');
      return;
    }

    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      await syncWorkspaceIfNeeded();
      const res = await fetch(
        `/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/plan/generate`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            goal: trimmed,
            runtimeMode,
            customRoles: plan?.roles,
            filesOverride: solverFiles.length > 0 ? solverFiles : undefined,
          }),
        }
      );
      const data = (await res.json()) as { plan?: MissionPlan; error?: string };
      if (!res.ok || !data.plan) {
        throw new Error(data.error || 'Failed to generate plan.');
      }
      setPlan(data.plan);
      setNotice(
        `Generated ${data.plan.duties.length} ordered steps across ${data.plan.roles.length} roles (${data.plan.modeUsed === 'llm' ? 'LLM' : 'Headless zero-LLM'}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate plan.');
    } finally {
      setGenerating(false);
    }
  };

  const handleChangeRoleAssignee = async (roleId: string, encodedTarget: string) => {
    if (!plan) return;
    let assigneeType: PlannerAssigneeType = 'headless';
    let agentId: string | undefined;
    let agentName = 'AutoMind Headless Worker';

    if (encodedTarget === 'human') {
      assigneeType = 'human';
      agentName = 'Human Owner';
    } else if (encodedTarget.startsWith('agent:')) {
      const targetId = encodedTarget.slice('agent:'.length);
      const found = activeExternalAgents.find((a) => a.id === targetId);
      if (found) {
        assigneeType = 'agent';
        agentId = found.id;
        agentName = found.name;
      }
    }

    const nextRoles = plan.roles.map((r) =>
      r.id === roleId ? { ...r, assigneeType, agentId, agentName } : r
    );
    await persistPlanUpdate(
      { ...plan, roles: nextRoles },
      `Routed role to ${agentName}.`
    );
  };

  const handleAddRole = async () => {
    if (!plan || !newRoleName.trim()) return;
    const nextRole: PlannerRole = {
      id: `role_${Date.now().toString(36)}`,
      name: newRoleName.trim(),
      kind: newRoleKind,
      assigneeType: 'headless',
      agentName: 'AutoMind Headless Worker',
      responsibilities:
        newRoleResp.trim() || 'Handles assigned steps and pre-assembly checks.',
      maxConcurrentDuties: 2,
    };
    await persistPlanUpdate(
      { ...plan, roles: [...plan.roles, nextRole] },
      `Added role "${nextRole.name}".`
    );
    setNewRoleName('');
    setNewRoleResp('');
    setShowAddRole(false);
  };

  const handleChangeDutyRole = async (dutyId: string, roleId: string) => {
    if (!plan) return;
    const nextDuties = plan.duties.map((d) =>
      d.id === dutyId ? { ...d, roleId } : d
    );
    await persistPlanUpdate({ ...plan, duties: nextDuties });
  };

  const handleAddDuty = async () => {
    if (!plan || !newDutyTitle.trim()) return;
    const chosenRole =
      plan.roles.find((r) => r.id === newDutyRoleId) || plan.roles[0];
    if (!chosenRole) return;

    const created: PlannedDuty = {
      id: `duty_${Date.now().toString(36)}`,
      order: plan.duties.length + 1,
      title: newDutyTitle.trim(),
      description:
        newDutyDesc.trim() || 'Complete this step and confirm readiness before assembly.',
      roleId: chosenRole.id,
      roleName: chosenRole.name,
      assigneeType: chosenRole.assigneeType,
      agentId: chosenRole.agentId,
      assigneeName: chosenRole.agentName,
      actionKind: newDutyAction,
      targetFiles: [],
      dependsOn: [],
      priority: 'normal',
      status: 'pending',
    };
    await persistPlanUpdate(
      { ...plan, duties: [...plan.duties, created] },
      `Added step "${created.title}".`
    );
    setNewDutyTitle('');
    setNewDutyDesc('');
    setShowAddDuty(false);
  };

  const handleRemoveDuty = async (dutyId: string) => {
    if (!plan) return;
    const nextDuties = plan.duties
      .filter((d) => d.id !== dutyId)
      .map((d) => ({
        ...d,
        dependsOn: d.dependsOn.filter((dep) => dep !== dutyId),
      }));
    await persistPlanUpdate({ ...plan, duties: nextDuties });
  };

  const handleDispatchDuty = async (duty: PlannedDuty, executeLocally = false) => {
    if (!adminToken) return;
    setRunningDutyId(duty.id);
    setError(null);
    setNotice(null);
    try {
      await syncWorkspaceIfNeeded();
      const res = await fetch(
        `/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/plan/duties/${encodeURIComponent(duty.id)}/dispatch`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ executeLocally, runtimeMode }),
        }
      );
      const data = (await res.json()) as {
        plan?: MissionPlan;
        duty?: PlannedDuty;
        updatedFiles?: SolverFile[];
        error?: string;
      };
      if (!res.ok || !data.plan) {
        throw new Error(data.error || 'Could not dispatch duty.');
      }
      setPlan(data.plan);
      if (data.updatedFiles && data.updatedFiles.length > 0) {
        onApplyUpdatedFiles(
          data.updatedFiles,
          `Applied verified output from "${duty.title}"`
        );
      }
      if (data.duty?.status === 'dispatched') {
        setNotice(`Outsourced "${duty.title}" to ${duty.assigneeName}.`);
      } else if (data.duty?.status === 'verified') {
        setNotice(`Verified step "${duty.title}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not dispatch duty.');
    } finally {
      setRunningDutyId(null);
    }
  };

  const handleMarkDutyVerified = async (duty: PlannedDuty) => {
    if (!adminToken) return;
    setRunningDutyId(duty.id);
    setError(null);
    try {
      const res = await fetch(
        `/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/plan/duties/${encodeURIComponent(duty.id)}/complete`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            status: 'verified',
            outputSummary: `Verified and signed off in Mission Planner.`,
          }),
        }
      );
      const data = (await res.json()) as { plan?: MissionPlan; error?: string };
      if (!res.ok || !data.plan) {
        throw new Error(data.error || 'Could not update step status.');
      }
      setPlan(data.plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update step status.');
    } finally {
      setRunningDutyId(null);
    }
  };

  const handleDispatchAllReady = async () => {
    if (!adminToken || !plan) return;
    setRunningAll(true);
    setError(null);
    setNotice(null);
    try {
      await syncWorkspaceIfNeeded();
      const res = await fetch(
        `/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/plan/dispatch-all`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ executeLocally: false, runtimeMode }),
        }
      );
      const data = (await res.json()) as {
        plan?: MissionPlan;
        dispatchedIds?: string[];
        updatedFiles?: SolverFile[];
        error?: string;
      };
      if (!res.ok || !data.plan) {
        throw new Error(data.error || 'Could not dispatch ready duties.');
      }
      setPlan(data.plan);
      if (data.updatedFiles && data.updatedFiles.length > 0) {
        onApplyUpdatedFiles(
          data.updatedFiles,
          `Applied pre-assembly duty results to workspace`
        );
      }
      const count = data.dispatchedIds?.length ?? 0;
      setNotice(
        count > 0
          ? `Processed ${count} ready step(s). ${data.plan.assemblyReadiness.readyForAssembly ? 'All pre-assembly steps verified — ready for Mesh Assembler.' : 'Waiting on outsourced or remaining steps.'}`
          : 'No unblocked pending steps to run right now.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not dispatch ready duties.');
    } finally {
      setRunningAll(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!plan) return;
    try {
      await navigator.clipboard.writeText(buildPlanMarkdown(plan));
      setCopiedMarkdown(true);
      setTimeout(() => setCopiedMarkdown(false), 1800);
    } catch {
      setError('Unable to copy plan to clipboard.');
    }
  };

  const dutyTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    plan?.duties.forEach((d) => map.set(d.id, `#${d.order} ${d.title}`));
    return map;
  }, [plan]);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
            <span>PRE-ASSEMBLY STAGE</span>
            <span>·</span>
            <span className="truncate">Workspace {activeWorkspaceId}</span>
            <span>·</span>
            <span className="tabular-nums">{pieces.length} files loaded</span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Mission Planner &amp; Duty Outsourcing
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Map the exact steps needed to reach a goal or outcome, assign roles and outsource
            duties to external MCP agents or headless workers, and verify readiness before Mesh
            Assembly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Runtime Mode Switch */}
          <div
            role="group"
            aria-label="Planner execution mode"
            className="inline-flex rounded-md border border-slate-200 bg-white p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeRuntimeMode('headless')}
              className={`min-h-[38px] rounded px-3 text-xs font-medium transition-colors ${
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
              className={`min-h-[38px] rounded px-3 text-xs font-medium transition-colors ${
                runtimeMode === 'llm'
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              With LLM
            </button>
          </div>

          <button
            type="button"
            onClick={onGoToAssembler}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors whitespace-nowrap ${
              plan?.assemblyReadiness.readyForAssembly
                ? 'bg-teal-700 text-white hover:bg-teal-800'
                : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>
              {plan?.assemblyReadiness.readyForAssembly
                ? 'Proceed to Mesh Assembler'
                : 'Mesh Assembler'}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Inline alerts */}
      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            <span>{error}</span>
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
        <div className="flex items-start justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800">
          <span className="flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-teal-700" />
            <span>{notice}</span>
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

      {!adminToken && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            A workspace admin token is needed to save plans and outsource duties to MCP agents.
          </div>
          <button
            type="button"
            onClick={onGoToSettings}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 shrink-0"
          >
            <Settings className="h-3.5 w-3.5" />
            Open Settings &amp; MCP
          </button>
        </div>
      )}

      {/* Step 1: Define Goal / Outcome */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              1. Goal or Target Outcome
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Works with uploaded project files or from scratch to map out what needs to happen
              step by step.
            </p>
          </div>
          {pieces.length === 0 && (
            <button
              type="button"
              onClick={onGoToLocator}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 underline self-start sm:self-auto"
            >
              Optional: Load files from Drive or local disk
            </button>
          )}
        </div>

        <textarea
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          rows={3}
          placeholder="Example: Translate the Chinese docs to English, repair failing modules, run sandbox tests, and confirm everything is clean before Mesh Assembly — or describe any outcome you want step-by-step plans for..."
          className="w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            <span className="text-slate-400 font-medium">Quick starters:</span>
            {GOAL_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setGoal(preset.goal)}
                className="text-slate-600 hover:text-blue-700 underline underline-offset-2"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={generating || !adminToken}
            onClick={handleGeneratePlan}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 shrink-0"
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : runtimeMode === 'llm' ? (
              <Sparkles className="h-4 w-4" />
            ) : (
              <Cpu className="h-4 w-4" />
            )}
            <span>
              {generating
                ? 'Building Plan...'
                : plan
                  ? 'Regenerate Plan & Duties'
                  : 'Generate Step-by-Step Plan'}
            </span>
          </button>
        </div>
      </section>

      {loadingPlan && !plan && (
        <div className="flex items-center gap-2 text-sm text-slate-500 py-6">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading saved plan for workspace {activeWorkspaceId}...
        </div>
      )}

      {plan && (
        <>
          {/* Compact KPI Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">Total Steps</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {plan.assemblyReadiness.totalDuties}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">Verified</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-teal-700">
                {plan.assemblyReadiness.verifiedDuties}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">Outsourced / Active</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-700">
                {plan.assemblyReadiness.dispatchedDuties}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">Pre-Assembly Gate</div>
              <div
                className={`mt-1 text-base font-semibold ${
                  plan.assemblyReadiness.readyForAssembly ? 'text-teal-700' : 'text-slate-800'
                }`}
              >
                {plan.assemblyReadiness.readyForAssembly
                  ? 'Ready for Assembly'
                  : `${plan.assemblyReadiness.blockingDutyIds.length} Remaining`}
              </div>
            </div>
          </div>

          {/* Step 2: Roles & Outsourcing Roster */}
          <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Users className="h-4 w-4 text-slate-500" />
                  <span>2. Roles &amp; Duty Outsourcing</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assign each role to AutoMind Headless, an authorized external MCP agent
                  (ChatGPT, AutoMind, etc.), or yourself.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onGoToSettings}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
                >
                  Manage MCP Agents ({activeExternalAgents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddRole((v) => !v)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Role
                </button>
              </div>
            </div>

            {showAddRole && (
              <div className="border-b border-slate-200 bg-slate-50 px-5 py-4 grid grid-cols-1 gap-3 sm:grid-cols-12">
                <input
                  type="text"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="Role title (e.g. Security Auditor)"
                  className="sm:col-span-4 min-h-[40px] rounded-md border border-slate-300 bg-white px-3 text-sm"
                />
                <select
                  value={newRoleKind}
                  onChange={(e) => setNewRoleKind(e.target.value as PlannerRoleKind)}
                  className="sm:col-span-3 min-h-[40px] rounded-md border border-slate-300 bg-white px-3 text-sm"
                >
                  {ROLE_KIND_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newRoleResp}
                  onChange={(e) => setNewRoleResp(e.target.value)}
                  placeholder="Responsibilities"
                  className="sm:col-span-3 min-h-[40px] rounded-md border border-slate-300 bg-white px-3 text-sm"
                />
                <button
                  type="button"
                  disabled={saving || !newRoleName.trim()}
                  onClick={handleAddRole}
                  className="sm:col-span-2 min-h-[40px] rounded-md bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Save Role
                </button>
              </div>
            )}

            <div className="divide-y divide-slate-200">
              {plan.roles.map((role) => {
                const currentValue =
                  role.assigneeType === 'human'
                    ? 'human'
                    : role.assigneeType === 'agent' && role.agentId
                      ? `agent:${role.agentId}`
                      : 'headless';
                const assignedCount = plan.duties.filter((d) => d.roleId === role.id).length;

                return (
                  <div
                    key={role.id}
                    className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-slate-900">
                        <span>{role.name}</span>
                        <span className="font-mono text-xs font-normal text-slate-400">
                          · {assignedCount} {assignedCount === 1 ? 'step' : 'steps'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{role.responsibilities}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label className="sr-only" htmlFor={`role-assign-${role.id}`}>
                        Assignee for {role.name}
                      </label>
                      <select
                        id={`role-assign-${role.id}`}
                        value={currentValue}
                        disabled={saving}
                        onChange={(e) => handleChangeRoleAssignee(role.id, e.target.value)}
                        className="min-h-[40px] w-full sm:w-60 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                      >
                        <option value="headless">AutoMind Headless Worker (No LLM)</option>
                        <option value="human">Human Owner (Manual Sign-Off)</option>
                        {activeExternalAgents.map((agent) => (
                          <option key={agent.id} value={`agent:${agent.id}`}>
                            MCP Agent: {agent.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Step 3: Ordered Step-by-Step Plan & Duty Dispatch Board */}
          <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <ListChecks className="h-4 w-4 text-slate-500" />
                  <span>3. {plan.title}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Execute or outsource steps in dependency order before handing off to Mesh
                  Assembler.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copiedMarkdown ? (
                    <Check className="h-3.5 w-3.5 text-teal-700" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedMarkdown ? 'Copied' : 'Copy Plan'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void fetchPlanAndAgents()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  disabled={runningAll || plan.assemblyReadiness.readyForAssembly}
                  onClick={handleDispatchAllReady}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {runningAll ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  <span>{runningAll ? 'Dispatching...' : 'Outsource & Run Ready Steps'}</span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-200">
              {plan.duties.map((duty) => {
                const statusInfo = formatDutyStatus(duty.status);
                const unmetDeps = duty.dependsOn.filter((depId) => {
                  const dep = plan.duties.find((x) => x.id === depId);
                  return dep && dep.status !== 'verified';
                });
                const isBlocked = unmetDeps.length > 0;
                const isBusy = runningDutyId === duty.id;
                const isExternalAgent = duty.assigneeType === 'agent' && Boolean(duty.agentId);

                return (
                  <div key={duty.id} className="px-5 py-4 space-y-3">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                          <span className="font-mono text-xs font-bold tabular-nums text-slate-400">
                            STEP {String(duty.order).padStart(2, '0')}
                          </span>
                          <h3 className="text-sm font-semibold text-slate-900">{duty.title}</h3>
                          <span className={`font-mono text-xs font-semibold ${statusInfo.className}`}>
                            · {statusInfo.label}
                          </span>
                        </div>

                        <p className="text-sm text-slate-600 leading-relaxed">
                          {duty.description}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-slate-500">
                          <span>{duty.roleName}</span>
                          <span>·</span>
                          <span className="text-slate-700 font-medium">{duty.assigneeName}</span>
                          <span>·</span>
                          <span>{ACTION_KIND_LABELS[duty.actionKind]}</span>
                          {duty.targetFiles.length > 0 && (
                            <>
                              <span>·</span>
                              <span className="tabular-nums">
                                {duty.targetFiles.length}{' '}
                                {duty.targetFiles.length === 1 ? 'file' : 'files'}
                              </span>
                            </>
                          )}
                          {duty.dependsOn.length > 0 && (
                            <>
                              <span>·</span>
                              <span>
                                After:{' '}
                                {duty.dependsOn
                                  .map((id) => dutyTitleMap.get(id)?.split(' ')[0] || id)
                                  .join(', ')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Step Actions */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          aria-label={`Role for step ${duty.order}`}
                          value={duty.roleId}
                          disabled={saving || isBusy}
                          onChange={(e) => handleChangeDutyRole(duty.id, e.target.value)}
                          className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-700"
                        >
                          {plan.roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>

                        {duty.status !== 'verified' && (
                          <>
                            <button
                              type="button"
                              disabled={isBlocked || isBusy}
                              onClick={() => handleDispatchDuty(duty, false)}
                              title={
                                isBlocked
                                  ? 'Complete upstream dependency steps first'
                                  : isExternalAgent
                                    ? `Outsource to MCP agent ${duty.assigneeName}`
                                    : 'Execute step now'
                              }
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : isExternalAgent ? (
                                <Send className="h-3.5 w-3.5" />
                              ) : duty.assigneeType === 'human' ? (
                                <UserCheck className="h-3.5 w-3.5" />
                              ) : (
                                <Play className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {isExternalAgent
                                  ? 'Outsource'
                                  : duty.assigneeType === 'human'
                                    ? 'Assign Owner'
                                    : 'Run Step'}
                              </span>
                            </button>

                            {isExternalAgent && (
                              <button
                                type="button"
                                disabled={isBlocked || isBusy}
                                onClick={() => handleDispatchDuty(duty, true)}
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                              >
                                Run Locally
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleMarkDutyVerified(duty)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-45"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Mark Done</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => handleRemoveDuty(duty.id)}
                          aria-label={`Remove step ${duty.order}`}
                          className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {duty.outputSummary && (
                      <div className="rounded-md bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 font-mono leading-relaxed">
                        {duty.outputSummary}
                        {duty.verifiedReceiptId && (
                          <span className="ml-2 text-slate-400">
                            · receipt {duty.verifiedReceiptId}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Add custom step footer */}
            <div className="border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              {!showAddDuty ? (
                <button
                  type="button"
                  onClick={() => {
                    setNewDutyRoleId(plan.roles[0]?.id || '');
                    setShowAddDuty(true);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800"
                >
                  <Plus className="h-4 w-4" />
                  Add custom step or pre-assembly duty
                </button>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <input
                    type="text"
                    value={newDutyTitle}
                    onChange={(e) => setNewDutyTitle(e.target.value)}
                    placeholder="Step title (what needs to happen)"
                    className="sm:col-span-4 min-h-[40px] rounded-md border border-slate-300 bg-white px-3 text-sm"
                  />
                  <input
                    type="text"
                    value={newDutyDesc}
                    onChange={(e) => setNewDutyDesc(e.target.value)}
                    placeholder="Expected outcome or deliverable"
                    className="sm:col-span-4 min-h-[40px] rounded-md border border-slate-300 bg-white px-3 text-sm"
                  />
                  <select
                    value={newDutyAction}
                    onChange={(e) => setNewDutyAction(e.target.value as DutyActionKind)}
                    className="sm:col-span-2 min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 text-xs"
                  >
                    {(Object.keys(ACTION_KIND_LABELS) as DutyActionKind[]).map((k) => (
                      <option key={k} value={k}>
                        {ACTION_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <div className="sm:col-span-2 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving || !newDutyTitle.trim()}
                      onClick={handleAddDuty}
                      className="flex-1 min-h-[40px] rounded-md bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddDuty(false)}
                      className="min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-600"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
