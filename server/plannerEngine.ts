import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  AgentCredentialSummary,
  DutyActionKind,
  DutyStatus,
  EngineRuntimeMode,
  MissionPlan,
  PlannedDuty,
  PlannerAssigneeType,
  PlannerRole,
  PlannerRoleKind,
  SolverFile,
} from '../src/types/automind.ts';
import {
  createIsolatedSandbox,
  inspectWorkspaceFiles,
  verifySandboxWorkspace,
} from './assignmentSandbox.ts';
import { runHeadlessAssignment } from './headlessSolver.ts';
import { containsNonEnglishScript, translateSingleFile } from './repoTranslator.ts';
import {
  type AuthenticatedAgent,
  NotFoundError,
  workspaceStore,
} from './workspaceStore.ts';

const WORKSPACE_ID_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, filePath);
}

function computeReadiness(duties: PlannedDuty[]): MissionPlan['assemblyReadiness'] {
  const verifiedDuties = duties.filter((d) => d.status === 'verified').length;
  const dispatchedDuties = duties.filter(
    (d) => d.status === 'dispatched' || d.status === 'in-progress'
  ).length;
  const blockingDutyIds = duties
    .filter((d) => d.status !== 'verified')
    .map((d) => d.id);
  return {
    totalDuties: duties.length,
    verifiedDuties,
    dispatchedDuties,
    readyForAssembly: duties.length > 0 && blockingDutyIds.length === 0,
    blockingDutyIds,
  };
}

function computePhase(duties: PlannedDuty[]): MissionPlan['phase'] {
  if (duties.length === 0) return 'planning';
  if (duties.every((d) => d.status === 'verified')) return 'ready-for-assembly';
  if (duties.some((d) => d.status !== 'pending')) return 'outsourcing';
  return 'planning';
}

function buildDefaultRoles(availableAgents: AgentCredentialSummary[]): PlannerRole[] {
  const activeWorkers = availableAgents.filter((a) => !a.revoked && !a.isAdminPrincipal);

  const pickAgent = (index: number): {
    assigneeType: PlannerAssigneeType;
    agentId?: string;
    agentName: string;
  } => {
    if (activeWorkers.length > 0) {
      const chosen = activeWorkers[index % activeWorkers.length];
      return {
        assigneeType: 'agent',
        agentId: chosen.id,
        agentName: chosen.name,
      };
    }
    return {
      assigneeType: 'headless',
      agentName: 'AutoMind Headless Worker',
    };
  };

  return [
    {
      id: 'role_architect',
      name: 'Systems Architect',
      kind: 'architect',
      ...pickAgent(0),
      responsibilities:
        'Audit project structure, map imports/exports, classify layers, and flag missing links before assembly.',
      maxConcurrentDuties: 2,
    },
    {
      id: 'role_translator',
      name: 'Localization & Docs Specialist',
      kind: 'translator',
      ...pickAgent(1),
      responsibilities:
        'Translate non-English documentation, comments, and UI strings safely without altering code syntax.',
      maxConcurrentDuties: 2,
    },
    {
      id: 'role_builder',
      name: 'Core Repair Engineer',
      kind: 'builder',
      ...pickAgent(2),
      responsibilities:
        'Resolve compile errors, missing exports, broken logic, and normalize core modules before assembly.',
      maxConcurrentDuties: 3,
    },
    {
      id: 'role_ui',
      name: 'Interface & Screen Lead',
      kind: 'ui',
      ...pickAgent(3),
      responsibilities:
        'Prepare UI screens, front-end navigation structure, and clean component exports for Mesh Assembly.',
      maxConcurrentDuties: 2,
    },
    {
      id: 'role_verifier',
      name: 'Independent QA & Verifier',
      kind: 'verifier',
      assigneeType: 'headless',
      agentName: 'AutoMind Isolated Sandbox',
      responsibilities:
        'Compile TypeScript/JavaScript and execute unit tests in an isolated sandbox to sign off pre-assembly readiness.',
      maxConcurrentDuties: 2,
    },
  ];
}

function syncDutyRoleFields(duty: PlannedDuty, roles: PlannerRole[]): PlannedDuty {
  const role = roles.find((r) => r.id === duty.roleId);
  if (!role) return duty;
  return {
    ...duty,
    roleName: role.name,
    assigneeType: role.assigneeType,
    agentId: role.agentId,
    assigneeName: role.agentName,
  };
}

/**
 * Generates a deterministic, zero-LLM pre-assembly mission plan from real project inspection
 * and distributes duties across roles and authorized agents.
 */
function generateHeadlessPlan(
  workspaceId: string,
  goal: string,
  files: SolverFile[],
  roles: PlannerRole[]
): MissionPlan {
  const now = new Date().toISOString();
  const deps = inspectWorkspaceFiles(files);

  const nonEnglishFiles = files
    .filter((f) => containsNonEnglishScript(f.content || ''))
    .map((f) => f.path);
  const codeFiles = deps
    .filter((d) => (d.language === 'typescript' || d.language === 'javascript') && !d.isTest)
    .map((d) => d.path);
  const uiFiles = files
    .filter((f) => /\.(tsx|jsx|html|css)$/i.test(f.path))
    .map((f) => f.path);
  const testFiles = deps.filter((d) => d.isTest).map((d) => d.path);
  const configFiles = files
    .filter((f) => /\.(json|ya?ml|toml|md)$/i.test(f.path))
    .map((f) => f.path);

  const byKind = (kind: PlannerRoleKind) =>
    roles.find((r) => r.kind === kind) || roles[0];

  const archRole = byKind('architect');
  const transRole = byKind('translator');
  const buildRole = byKind('builder');
  const uiRole = byKind('ui');
  const verifyRole = byKind('verifier');

  const duties: PlannedDuty[] = [];
  let order = 1;

  // Goal-to-Outcome Blueprint mode when no workspace files are loaded yet:
  // Produce a clear, ordered step-by-step plan of what needs to happen to reach the goal.
  if (files.length === 0) {
    const lowerGoal = goal.toLowerCase();

    const step1Id = `duty_${crypto.randomBytes(4).toString('hex')}`;
    duties.push(
      syncDutyRoleFields(
        {
          id: step1Id,
          order: order++,
          title: 'Define target outcome, scope & success criteria',
          description: `Break down "${goal}" into concrete deliverables, inputs, constraints, and what "done" looks like before any building or assembly starts.`,
          roleId: archRole.id,
          roleName: archRole.name,
          assigneeType: archRole.assigneeType,
          agentId: archRole.agentId,
          assigneeName: archRole.agentName,
          actionKind: 'custom',
          targetFiles: [],
          dependsOn: [],
          priority: 'high',
          status: 'pending',
        },
        roles
      )
    );

    const step2Id = `duty_${crypto.randomBytes(4).toString('hex')}`;
    duties.push(
      syncDutyRoleFields(
        {
          id: step2Id,
          order: order++,
          title: 'Map architecture, modules & required inputs',
          description:
            'List the core pieces, files, external integrations, or data structures needed, and decide which pieces will be sourced from Drive, GitHub, or created fresh.',
          roleId: archRole.id,
          roleName: archRole.name,
          assigneeType: archRole.assigneeType,
          agentId: archRole.agentId,
          assigneeName: archRole.agentName,
          actionKind: 'inspect',
          targetFiles: [],
          dependsOn: [step1Id],
          priority: 'high',
          status: 'pending',
        },
        roles
      )
    );

    const parallelDeps: string[] = [step2Id];

    if (/translat|chinese|english|localiz|language|docs/.test(lowerGoal)) {
      const stepTransId = `duty_${crypto.randomBytes(4).toString('hex')}`;
      duties.push(
        syncDutyRoleFields(
          {
            id: stepTransId,
            order: order++,
            title: 'Translate documentation, comments & user-facing text',
            description:
              'Convert human-readable words into the target language cleanly without altering code syntax or identifiers.',
            roleId: transRole.id,
            roleName: transRole.name,
            assigneeType: transRole.assigneeType,
            agentId: transRole.agentId,
            assigneeName: transRole.agentName,
            actionKind: 'translate',
            targetFiles: [],
            dependsOn: [step2Id],
            priority: 'high',
            status: 'pending',
          },
          roles
        )
      );
      parallelDeps.push(stepTransId);
    }

    const stepCoreId = `duty_${crypto.randomBytes(4).toString('hex')}`;
    duties.push(
      syncDutyRoleFields(
        {
          id: stepCoreId,
          order: order++,
          title: 'Build or prepare core functionality & logic',
          description: `Implement, repair, or source the main working components required to deliver "${goal}", keeping each module independently testable.`,
          roleId: buildRole.id,
          roleName: buildRole.name,
          assigneeType: buildRole.assigneeType,
          agentId: buildRole.agentId,
          assigneeName: buildRole.agentName,
          actionKind: 'repair',
          targetFiles: [],
          dependsOn: [step2Id],
          priority: 'high',
          status: 'pending',
        },
        roles
      )
    );
    parallelDeps.push(stepCoreId);

    const stepUiId = `duty_${crypto.randomBytes(4).toString('hex')}`;
    duties.push(
      syncDutyRoleFields(
        {
          id: stepUiId,
          order: order++,
          title: 'Design user experience, screens & workflow handoffs',
          description:
            'Outline or assemble the user-facing screens, controls, and navigation paths so every action connects cleanly to the core logic.',
          roleId: uiRole.id,
          roleName: uiRole.name,
          assigneeType: uiRole.assigneeType,
          agentId: uiRole.agentId,
          assigneeName: uiRole.agentName,
          actionKind: 'assemble-prep',
          targetFiles: [],
          dependsOn: [step2Id],
          priority: 'normal',
          status: 'pending',
        },
        roles
      )
    );
    parallelDeps.push(stepUiId);

    if (/deploy|host|docker|server|mcp|agent|api|release|launch/.test(lowerGoal)) {
      const stepOpsId = `duty_${crypto.randomBytes(4).toString('hex')}`;
      duties.push(
        syncDutyRoleFields(
          {
            id: stepOpsId,
            order: order++,
            title: 'Configure environment, permissions & deployment readiness',
            description:
              'Set up runtime configuration, agent access or environment variables, and verify the deployment path before final rollout.',
            roleId: archRole.id,
            roleName: archRole.name,
            assigneeType: archRole.assigneeType,
            agentId: archRole.agentId,
            assigneeName: archRole.agentName,
            actionKind: 'custom',
            targetFiles: [],
            dependsOn: [stepCoreId],
            priority: 'normal',
            status: 'pending',
          },
          roles
        )
      );
      parallelDeps.push(stepOpsId);
    }

    const stepVerifyId = `duty_${crypto.randomBytes(4).toString('hex')}`;
    duties.push(
      syncDutyRoleFields(
        {
          id: stepVerifyId,
          order: order++,
          title: 'Verify outcome & approve handoff to Mesh Assembler',
          description:
            'Check every deliverable against the original goal, run compile/tests if files were added, and confirm readiness for assembly or launch.',
          roleId: verifyRole.id,
          roleName: verifyRole.name,
          assigneeType: verifyRole.assigneeType,
          agentId: verifyRole.agentId,
          assigneeName: verifyRole.agentName,
          actionKind: 'test',
          targetFiles: [],
          dependsOn: parallelDeps,
          priority: 'high',
          status: 'pending',
        },
        roles
      )
    );

    return {
      id: `plan_${crypto.randomBytes(6).toString('hex')}`,
      workspaceId,
      title: `Action Plan: ${goal.slice(0, 64)}`,
      goal,
      modeUsed: 'headless',
      phase: computePhase(duties),
      createdAt: now,
      updatedAt: now,
      roles,
      duties,
      assemblyReadiness: computeReadiness(duties),
    };
  }

  // Duty 1: Always start with dependency & architecture inspection
  const dutyInspectId = `duty_${crypto.randomBytes(4).toString('hex')}`;
  duties.push(
    syncDutyRoleFields(
      {
        id: dutyInspectId,
        order: order++,
        title: 'Inspect project structure & dependency graph',
        description: `Map all ${files.length} workspace files, exports, imports, and layer boundaries to plan the path to: "${goal}".`,
        roleId: archRole.id,
        roleName: archRole.name,
        assigneeType: archRole.assigneeType,
        agentId: archRole.agentId,
        assigneeName: archRole.agentName,
        actionKind: 'inspect',
        targetFiles: files.map((f) => f.path),
        dependsOn: [],
        priority: 'high',
        status: 'pending',
      },
      roles
    )
  );

  const upstreamBeforeVerify: string[] = [dutyInspectId];

  // Duty 2 (conditional): Translate non-English files before building/assembling
  if (nonEnglishFiles.length > 0 || /translat|chinese|english|localiz/i.test(goal)) {
    const dutyTranslateId = `duty_${crypto.randomBytes(4).toString('hex')}`;
    duties.push(
      syncDutyRoleFields(
        {
          id: dutyTranslateId,
          order: order++,
          title: 'Translate non-English docs, comments & UI strings',
          description:
            nonEnglishFiles.length > 0
              ? `Code-safely translate human-readable text in ${nonEnglishFiles.length} detected non-English file(s) before assembly.`
              : 'Review project documentation and strings for consistent English labels prior to assembly.',
          roleId: transRole.id,
          roleName: transRole.name,
          assigneeType: transRole.assigneeType,
          agentId: transRole.agentId,
          assigneeName: transRole.agentName,
          actionKind: 'translate',
          targetFiles: nonEnglishFiles.length > 0 ? nonEnglishFiles : configFiles,
          dependsOn: [dutyInspectId],
          priority: 'high',
          status: 'pending',
        },
        roles
      )
    );
    upstreamBeforeVerify.push(dutyTranslateId);
  }

  // Duty 3: Core code repair & normalization
  if (codeFiles.length > 0) {
    const dutyRepairId = `duty_${crypto.randomBytes(4).toString('hex')}`;
    duties.push(
      syncDutyRoleFields(
        {
          id: dutyRepairId,
          order: order++,
          title: 'Repair & stabilize core modules',
          description: `Verify and repair ${codeFiles.length} core source file(s) so all imports, exports, and logic compile cleanly.`,
          roleId: buildRole.id,
          roleName: buildRole.name,
          assigneeType: buildRole.assigneeType,
          agentId: buildRole.agentId,
          assigneeName: buildRole.agentName,
          actionKind: 'repair',
          targetFiles: codeFiles,
          dependsOn: [dutyInspectId],
          priority: 'high',
          status: 'pending',
        },
        roles
      )
    );
    upstreamBeforeVerify.push(dutyRepairId);
  }

  // Duty 4 (conditional): UI screens & navigation readiness
  if (uiFiles.length > 0 || /screen|page|ui|nav|layout|dashboard/i.test(goal)) {
    const dutyUiId = `duty_${crypto.randomBytes(4).toString('hex')}`;
    duties.push(
      syncDutyRoleFields(
        {
          id: dutyUiId,
          order: order++,
          title: 'Prepare UI screens & navigation wiring',
          description:
            uiFiles.length > 0
              ? `Check ${uiFiles.length} interface file(s) for clean exports and interactive links prior to Mesh Assembly.`
              : 'Define front-end screen structure and entry routes before assembling the unified app.',
          roleId: uiRole.id,
          roleName: uiRole.name,
          assigneeType: uiRole.assigneeType,
          agentId: uiRole.agentId,
          assigneeName: uiRole.agentName,
          actionKind: 'assemble-prep',
          targetFiles: uiFiles,
          dependsOn: [dutyInspectId],
          priority: 'normal',
          status: 'pending',
        },
        roles
      )
    );
    upstreamBeforeVerify.push(dutyUiId);
  }

  // Duty 5: Independent sandbox compile + test gate before Mesh Assembler
  const dutyVerifyId = `duty_${crypto.randomBytes(4).toString('hex')}`;
  duties.push(
    syncDutyRoleFields(
      {
        id: dutyVerifyId,
        order: order++,
        title: 'Run pre-assembly sandbox compile & test gate',
        description:
          testFiles.length > 0
            ? `Compile project and run ${testFiles.length} test suite file(s) in an isolated sandbox to approve handoff to Mesh Assembler.`
            : 'Compile all workspace files in an isolated sandbox and verify zero blocking syntax errors before Mesh Assembly.',
        roleId: verifyRole.id,
        roleName: verifyRole.name,
        assigneeType: verifyRole.assigneeType,
        agentId: verifyRole.agentId,
        assigneeName: verifyRole.agentName,
        actionKind: 'test',
        targetFiles: testFiles.length > 0 ? testFiles : files.map((f) => f.path),
        dependsOn: upstreamBeforeVerify,
        priority: 'high',
        status: 'pending',
      },
      roles
    )
  );

  return {
    id: `plan_${crypto.randomBytes(6).toString('hex')}`,
    workspaceId,
    title: `Pre-Assembly Plan: ${goal.slice(0, 64)}`,
    goal,
    modeUsed: 'headless',
    phase: computePhase(duties),
    createdAt: now,
    updatedAt: now,
    roles,
    duties,
    assemblyReadiness: computeReadiness(duties),
  };
}

/**
 * Generates an AI-assisted step-by-step & pre-assembly plan using @google/genai (gemini-4-hydrogen)
 * grounded in the user's goal, roles, and any workspace files present.
 */
async function generateLlmPlan(
  workspaceId: string,
  goal: string,
  files: SolverFile[],
  roles: PlannerRole[],
  apiKey: string
): Promise<MissionPlan> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const deps = inspectWorkspaceFiles(files);
  const fileIndex = deps
    .slice(0, 150)
    .map(
      (d) =>
        `- ${d.path} (${d.language}, ${d.lines} lines, test=${d.isTest}, exports=[${d.exports.slice(0, 5).join(', ')}])`
    )
    .join('\n');

  const roleIndex = roles
    .map((r) => `- roleId="${r.id}" name="${r.name}" kind=${r.kind} assignee="${r.agentName}": ${r.responsibilities}`)
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: [
      `GOAL OR TARGET OUTCOME: ${goal}`,
      '',
      'AVAILABLE ROLES TO DISTRIBUTE STEPS / DUTIES TO:',
      roleIndex,
      '',
      `WORKSPACE FILES (${files.length} total):`,
      fileIndex || '(no files uploaded yet — create a clear, actionable step-by-step plan of everything that needs to happen to reach the goal)',
    ].join('\n'),
    config: {
      systemInstruction:
        'You are the AutoMind Mission & Pre-Assembly Planner. Given a goal or desired outcome, produce 4 to 8 clear, concrete, ordered steps explaining exactly what needs to happen to achieve that outcome (and prepare/outsource duties before Mesh Assembly when files exist). For each step, write an actionable title and specific description of what will be produced or verified, assign one of the provided roleId values, choose actionKind (inspect, translate, repair, test, assemble-prep, custom), list relevant targetFiles if workspace files exist (or empty array if planning from scratch), and specify dependsOnIndices (0-based indices of earlier steps that must finish first). Always end with a clear verification or readiness sign-off step.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          duties: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                roleId: { type: Type.STRING },
                actionKind: {
                  type: Type.STRING,
                  enum: ['inspect', 'translate', 'repair', 'test', 'assemble-prep', 'custom'],
                },
                targetFiles: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                dependsOnIndices: {
                  type: Type.ARRAY,
                  items: { type: Type.INTEGER },
                },
                priority: {
                  type: Type.STRING,
                  enum: ['high', 'normal', 'low'],
                },
              },
              required: ['title', 'description', 'roleId', 'actionKind', 'priority'],
            },
          },
        },
        required: ['title', 'duties'],
      },
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new Error('The planner model returned an empty response. Try again or switch to Headless mode.');
  }

  let parsed: {
    title?: string;
    duties?: Array<{
      title: string;
      description: string;
      roleId: string;
      actionKind: DutyActionKind;
      targetFiles?: string[];
      dependsOnIndices?: number[];
      priority?: 'high' | 'normal' | 'low';
    }>;
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    parsed = JSON.parse(cleaned);
  }

  const rawDuties = Array.isArray(parsed.duties) ? parsed.duties : [];
  if (rawDuties.length === 0) {
    throw new Error('The planner model produced no duties. Try refining your mission goal.');
  }

  const now = new Date().toISOString();
  const validRoleIds = new Set(roles.map((r) => r.id));
  const ids = rawDuties.map(() => `duty_${crypto.randomBytes(4).toString('hex')}`);

  const duties: PlannedDuty[] = rawDuties.map((d, idx) => {
    const resolvedRoleId = validRoleIds.has(d.roleId) ? d.roleId : roles[0].id;
    const depIds = Array.isArray(d.dependsOnIndices)
      ? d.dependsOnIndices
          .filter((i) => Number.isInteger(i) && i >= 0 && i < idx)
          .map((i) => ids[i])
      : [];
    return syncDutyRoleFields(
      {
        id: ids[idx],
        order: idx + 1,
        title: String(d.title || `Duty ${idx + 1}`).trim(),
        description: String(d.description || '').trim(),
        roleId: resolvedRoleId,
        roleName: roles[0].name,
        assigneeType: roles[0].assigneeType,
        agentId: roles[0].agentId,
        assigneeName: roles[0].agentName,
        actionKind: d.actionKind || 'custom',
        targetFiles: Array.isArray(d.targetFiles) ? d.targetFiles.map(String) : [],
        dependsOn: depIds,
        priority: d.priority === 'high' || d.priority === 'low' ? d.priority : 'normal',
        status: 'pending',
      },
      roles
    );
  });

  return {
    id: `plan_${crypto.randomBytes(6).toString('hex')}`,
    workspaceId,
    title: String(parsed.title || `Pre-Assembly Plan: ${goal.slice(0, 64)}`).trim(),
    goal,
    modeUsed: 'llm',
    phase: computePhase(duties),
    createdAt: now,
    updatedAt: now,
    roles,
    duties,
    assemblyReadiness: computeReadiness(duties),
  };
}

class MissionPlannerStore {
  private plans = new Map<string, MissionPlan>();

  private getPlansDir(): string {
    return path.join(workspaceStore.getDataDir(), 'plans');
  }

  private resolvePlanFile(workspaceId: string): string {
    if (!WORKSPACE_ID_REGEX.test(workspaceId)) {
      throw new Error(`Invalid workspace ID "${workspaceId}".`);
    }
    const dir = path.resolve(this.getPlansDir());
    const target = path.resolve(dir, `${workspaceId}.json`);
    const boundary = dir.endsWith(path.sep) ? dir : `${dir}${path.sep}`;
    if (!target.startsWith(boundary)) {
      throw new Error(`Blocked plan path outside data root: ${workspaceId}`);
    }
    return target;
  }

  private loadFromDiskIfPresent(workspaceId: string): MissionPlan | null {
    if (this.plans.has(workspaceId)) {
      return this.plans.get(workspaceId)!;
    }
    const file = this.resolvePlanFile(workspaceId);
    if (!fsSync.existsSync(file)) return null;
    try {
      const parsed = JSON.parse(fsSync.readFileSync(file, 'utf8')) as MissionPlan;
      if (parsed && typeof parsed.id === 'string' && Array.isArray(parsed.duties)) {
        parsed.assemblyReadiness = computeReadiness(parsed.duties);
        parsed.phase = computePhase(parsed.duties);
        this.plans.set(workspaceId, parsed);
        return parsed;
      }
    } catch {
      // Ignore corrupt plan file
    }
    return null;
  }

  private async persistPlan(plan: MissionPlan): Promise<MissionPlan> {
    plan.duties = plan.duties.map((d, idx) =>
      syncDutyRoleFields({ ...d, order: idx + 1 }, plan.roles)
    );
    plan.assemblyReadiness = computeReadiness(plan.duties);
    plan.phase = computePhase(plan.duties);
    plan.updatedAt = new Date().toISOString();
    this.plans.set(plan.workspaceId, plan);
    await atomicWriteJson(this.resolvePlanFile(plan.workspaceId), plan);
    return plan;
  }

  getPlanForAgent(agent: AuthenticatedAgent, workspaceId: string): MissionPlan | null {
    workspaceStore.getWorkspaceForAgent(agent, workspaceId, 'read');
    return this.loadFromDiskIfPresent(workspaceId);
  }

  async generatePlan(
    agent: AuthenticatedAgent,
    workspaceId: string,
    input: {
      goal: string;
      runtimeMode: EngineRuntimeMode;
      customRoles?: PlannerRole[];
      filesOverride?: SolverFile[];
      apiKey?: string;
    }
  ): Promise<MissionPlan> {
    const ws = workspaceStore.getWorkspaceForAgent(agent, workspaceId, 'write');
    const goal = String(input.goal || '').trim();
    if (!goal) {
      throw new Error('Describe the mission goal before generating a plan.');
    }

    const files =
      Array.isArray(input.filesOverride) && input.filesOverride.length > 0
        ? input.filesOverride
        : ws.files;

    const roles =
      Array.isArray(input.customRoles) && input.customRoles.length > 0
        ? input.customRoles
        : buildDefaultRoles(workspaceStore.listAgents());

    const plan =
      input.runtimeMode === 'llm'
        ? await (async () => {
            if (!input.apiKey || input.apiKey === 'MY_GEMINI_API_KEY') {
              throw new Error(
                'GEMINI_API_KEY is not configured on the server. Switch to Headless (No LLM) mode to generate plans natively without an LLM.'
              );
            }
            return generateLlmPlan(workspaceId, goal, files, roles, input.apiKey);
          })()
        : generateHeadlessPlan(workspaceId, goal, files, roles);

    return this.persistPlan(plan);
  }

  async savePlan(
    agent: AuthenticatedAgent,
    workspaceId: string,
    updatedPlan: MissionPlan
  ): Promise<MissionPlan> {
    workspaceStore.getWorkspaceForAgent(agent, workspaceId, 'write');
    const existing = this.loadFromDiskIfPresent(workspaceId);
    const now = new Date().toISOString();
    const next: MissionPlan = {
      ...updatedPlan,
      id: updatedPlan.id || existing?.id || `plan_${crypto.randomBytes(6).toString('hex')}`,
      workspaceId,
      createdAt: existing?.createdAt || updatedPlan.createdAt || now,
      updatedAt: now,
      roles: Array.isArray(updatedPlan.roles) ? updatedPlan.roles : buildDefaultRoles(workspaceStore.listAgents()),
      duties: Array.isArray(updatedPlan.duties) ? updatedPlan.duties : [],
      assemblyReadiness: computeReadiness(Array.isArray(updatedPlan.duties) ? updatedPlan.duties : []),
      phase: computePhase(Array.isArray(updatedPlan.duties) ? updatedPlan.duties : []),
    };
    return this.persistPlan(next);
  }

  async claimDuty(
    agent: AuthenticatedAgent,
    workspaceId: string,
    dutyId: string
  ): Promise<{ plan: MissionPlan; duty: PlannedDuty }> {
    const ws = workspaceStore.getWorkspaceForAgent(agent, workspaceId, 'read');
    const plan = this.loadFromDiskIfPresent(workspaceId);
    if (!plan) throw new NotFoundError(`No mission plan exists for workspace "${workspaceId}".`);
    const duty = plan.duties.find((d) => d.id === dutyId);
    if (!duty) throw new NotFoundError(`Duty "${dutyId}" not found in workspace "${workspaceId}".`);

    // Check upstream dependencies
    const unmet = duty.dependsOn.filter((depId) => {
      const dep = plan.duties.find((d) => d.id === depId);
      return dep && dep.status !== 'verified';
    });
    if (unmet.length > 0) {
      throw new Error(`Duty "${duty.title}" is waiting on upstream duties: ${unmet.join(', ')}.`);
    }

    duty.status = 'in-progress';
    duty.agentId = agent.id;
    duty.assigneeName = agent.name;
    duty.dispatchedAt = duty.dispatchedAt || new Date().toISOString();
    duty.outsourcedWorkspaceId = duty.outsourcedWorkspaceId || ws.id;
    await this.persistPlan(plan);
    return { plan, duty: { ...duty } };
  }

  async completeDuty(
    agent: AuthenticatedAgent,
    workspaceId: string,
    dutyId: string,
    outcome: {
      status: 'verified' | 'failed';
      outputSummary: string;
      verifiedReceiptId?: string;
    }
  ): Promise<{ plan: MissionPlan; duty: PlannedDuty }> {
    workspaceStore.getWorkspaceForAgent(agent, workspaceId, 'read');
    const plan = this.loadFromDiskIfPresent(workspaceId);
    if (!plan) throw new NotFoundError(`No mission plan exists for workspace "${workspaceId}".`);
    const duty = plan.duties.find((d) => d.id === dutyId);
    if (!duty) throw new NotFoundError(`Duty "${dutyId}" not found in workspace "${workspaceId}".`);

    duty.status = outcome.status;
    duty.outputSummary = outcome.outputSummary.trim() || `Marked ${outcome.status} by ${agent.name}.`;
    duty.verifiedReceiptId = outcome.verifiedReceiptId;
    duty.completedAt = new Date().toISOString();
    await this.persistPlan(plan);
    return { plan, duty: { ...duty } };
  }

  /**
   * Outsources or executes a single pre-assembly duty:
   * - If assigned to an external MCP agent (and not forced local), grants workspace share and marks dispatched
   *   so that external agent (ChatGPT, AutoMind, etc.) can claim & complete it over MCP Streamable HTTP.
   * - If assigned to AutoMind Headless (or executeLocally=true), runs the real deterministic engine (inspect / translate / headless repair / sandbox test).
   */
  async dispatchDuty(
    agent: AuthenticatedAgent,
    workspaceId: string,
    dutyId: string,
    options?: {
      executeLocally?: boolean;
      runtimeMode?: EngineRuntimeMode;
      apiKey?: string;
    }
  ): Promise<{ plan: MissionPlan; duty: PlannedDuty; updatedFiles?: SolverFile[] }> {
    const ws = workspaceStore.getWorkspaceForAgent(agent, workspaceId, 'execute');
    const plan = this.loadFromDiskIfPresent(workspaceId);
    if (!plan) throw new NotFoundError(`No mission plan exists for workspace "${workspaceId}".`);
    let duty = plan.duties.find((d) => d.id === dutyId);
    if (!duty) throw new NotFoundError(`Duty "${dutyId}" not found in workspace "${workspaceId}".`);

    const unmet = duty.dependsOn.filter((depId) => {
      const dep = plan.duties.find((d) => d.id === depId);
      return dep && dep.status !== 'verified';
    });
    if (unmet.length > 0) {
      throw new Error(
        `Cannot dispatch "${duty.title}" until upstream duties are verified (${unmet.length} remaining).`
      );
    }

    const now = new Date().toISOString();
    duty.dispatchedAt = now;

    // External MCP agent outsourcing handoff (unless operator clicks Run Locally)
    if (duty.assigneeType === 'agent' && duty.agentId && !options?.executeLocally) {
      try {
        await workspaceStore.shareWorkspace(agent, workspaceId, duty.agentId, 'write');
      } catch {
        // Ignore if already shared or caller lacks share perm on non-owned ws
      }
      duty.status = 'dispatched';
      duty.outsourcedWorkspaceId = workspaceId;
      duty.outputSummary = `Outsourced to MCP agent "${duty.assigneeName}" (${duty.agentId}) with write access to workspace "${workspaceId}". Waiting for agent to call plan_claim_duty / plan_complete_duty.`;
      await this.persistPlan(plan);
      return { plan, duty: { ...duty } };
    }

    if (duty.assigneeType === 'human' && !options?.executeLocally) {
      duty.status = 'dispatched';
      duty.outsourcedWorkspaceId = workspaceId;
      duty.outputSummary = `Assigned to ${duty.assigneeName} for manual review before Mesh Assembly.`;
      await this.persistPlan(plan);
      return { plan, duty: { ...duty } };
    }

    // Real local execution (Zero-LLM Headless Worker)
    duty.status = 'in-progress';
    await this.persistPlan(plan);
    duty = plan.duties.find((d) => d.id === dutyId) ?? duty;

    const files = ws.files.map((f) => ({ ...f }));
    if (files.length === 0) {
      duty.status = 'verified';
      duty.completedAt = new Date().toISOString();
      duty.outputSummary = 'No workspace files loaded yet; checklist duty marked ready for assembly.';
      await this.persistPlan(plan);
      return { plan, duty: { ...duty } };
    }

    let updatedFiles: SolverFile[] | undefined;

    try {
      if (duty.actionKind === 'inspect' || duty.actionKind === 'assemble-prep') {
        const deps = inspectWorkspaceFiles(files);
        const totalExports = deps.reduce((acc, d) => acc + d.exports.length, 0);
        const totalImports = deps.reduce((acc, d) => acc + d.imports.length, 0);
        const testCount = deps.filter((d) => d.isTest).length;
        duty.status = 'verified';
        duty.completedAt = new Date().toISOString();
        duty.verifiedReceiptId = `inspect_${Date.now()}`;
        duty.outputSummary = `Audited ${deps.length} files (${totalExports} exports, ${totalImports} imports, ${testCount} test files). Ready for downstream duties.`;
      } else if (duty.actionKind === 'translate') {
        const targetSet = new Set(duty.targetFiles);
        const targets =
          targetSet.size > 0
            ? files.filter((f) => targetSet.has(f.path))
            : files.filter((f) => containsNonEnglishScript(f.content || ''));

        let changedCount = 0;
        let segmentsTranslated = 0;
        const nextFiles = files.map((f) => ({ ...f }));

        for (const t of targets) {
          const res = await translateSingleFile({
            path: t.path,
            content: t.content,
            targetLanguage: 'English',
            scope: 'docs-comments-ui',
            runtimeMode: options?.runtimeMode || 'headless',
            apiKey: options?.apiKey,
          });
          if (res.changed) {
            const idx = nextFiles.findIndex((f) => f.path === t.path);
            if (idx !== -1) nextFiles[idx].content = res.translatedContent;
            changedCount++;
            segmentsTranslated += res.segmentsTranslated;
          }
        }

        if (changedCount > 0) {
          await workspaceStore.syncWorkspaceFiles(agent, workspaceId, { files: nextFiles });
          updatedFiles = nextFiles;
        }
        duty.status = 'verified';
        duty.completedAt = new Date().toISOString();
        duty.verifiedReceiptId = `translate_${Date.now()}`;
        duty.outputSummary =
          changedCount > 0
            ? `Translated ${segmentsTranslated} segment(s) across ${changedCount} file(s) and saved to workspace "${workspaceId}".`
            : `Scanned ${targets.length} file(s); no additional non-English text needed translation.`;
      } else if (duty.actionKind === 'repair') {
        const sharedLearned = workspaceStore.listVerifiedLearnedSolutions();
        const summary = await runHeadlessAssignment(
          {
            assignment: `${duty.title}: ${duty.description}`,
            files,
            verifyMode: 'auto',
            maxIterations: 4,
            learnedSolutions: sharedLearned,
          },
          () => {}
        );

        if (summary.verified && summary.allDiffs.length > 0) {
          await workspaceStore.syncWorkspaceFiles(agent, workspaceId, {
            files: summary.finalFiles,
          });
          updatedFiles = summary.finalFiles;
        }

        duty.status = summary.verified ? 'verified' : 'failed';
        duty.completedAt = new Date().toISOString();
        duty.verifiedReceiptId = summary.receipt?.runId;
        duty.outputSummary = summary.verified
          ? `Verified headless repair (${summary.allDiffs.length} file(s) updated, run ${summary.receipt?.runId || 'ok'}).`
          : `Repair did not reach clean verification: ${summary.summary}`;
      } else if (duty.actionKind === 'test') {
        let sandbox: Awaited<ReturnType<typeof createIsolatedSandbox>> | null = null;
        try {
          sandbox = await createIsolatedSandbox(files);
          const execRes = await verifySandboxWorkspace(sandbox.sandboxDir, files, 'auto');
          duty.status = execRes.ok ? 'verified' : 'failed';
          duty.completedAt = new Date().toISOString();
          duty.verifiedReceiptId = `sandbox_${Date.now()}`;
          duty.outputSummary = execRes.ok
            ? `Sandbox verification PASSED (${execRes.commandLabel}${typeof execRes.testsPassed === 'number' ? ` · ${execRes.testsPassed}/${execRes.testsTotal ?? execRes.testsPassed} tests` : ''}).`
            : `Sandbox verification FAILED (${execRes.commandLabel}): ${(execRes.stderr || execRes.stdout).trim().slice(0, 220)}`;
        } finally {
          if (sandbox) await sandbox.cleanup().catch(() => {});
        }
      } else {
        duty.status = 'verified';
        duty.completedAt = new Date().toISOString();
        duty.outputSummary = `Completed custom pre-assembly duty "${duty.title}".`;
      }
    } catch (err) {
      duty.status = 'failed';
      duty.completedAt = new Date().toISOString();
      duty.outputSummary = err instanceof Error ? err.message : 'Duty execution failed.';
    }

    await this.persistPlan(plan);
    return { plan, duty: { ...duty }, updatedFiles };
  }

  /**
   * Dispatches all pending duties whose upstream dependencies are already verified.
   */
  async dispatchAllReadyDuties(
    agent: AuthenticatedAgent,
    workspaceId: string,
    options?: {
      executeLocally?: boolean;
      runtimeMode?: EngineRuntimeMode;
      apiKey?: string;
    }
  ): Promise<{ plan: MissionPlan; dispatchedIds: string[]; updatedFiles?: SolverFile[] }> {
    const plan = this.loadFromDiskIfPresent(workspaceId);
    if (!plan) throw new NotFoundError(`No mission plan exists for workspace "${workspaceId}".`);

    const dispatchedIds: string[] = [];
    let latestUpdatedFiles: SolverFile[] | undefined;

    // Run wave-by-wave until no more ready pending duties remain (max 6 waves)
    for (let wave = 0; wave < 6; wave++) {
      const current = this.loadFromDiskIfPresent(workspaceId)!;
      const ready = current.duties.filter(
        (d) =>
          d.status === 'pending' &&
          d.dependsOn.every((depId) => {
            const dep = current.duties.find((x) => x.id === depId);
            return !dep || dep.status === 'verified';
          })
      );
      if (ready.length === 0) break;

      let progressed = false;
      for (const duty of ready) {
        const res = await this.dispatchDuty(agent, workspaceId, duty.id, options);
        dispatchedIds.push(duty.id);
        if (res.updatedFiles) latestUpdatedFiles = res.updatedFiles;
        if (res.duty.status === 'verified') {
          progressed = true;
        }
      }
      if (!progressed) break;
    }

    return {
      plan: this.loadFromDiskIfPresent(workspaceId)!,
      dispatchedIds,
      updatedFiles: latestUpdatedFiles,
    };
  }
}

export const missionPlanner = new MissionPlannerStore();
