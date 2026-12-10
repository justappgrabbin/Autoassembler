import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import type {
  AcquiredPropertyRecord,
  ActiveSystemRuntimePayload,
  BantuConcordClass,
  BantuVerbalExtension,
  CanonicalDimensionName,
  CanonicalGenerativeAddress,
  EstablishedFactoryAuthority,
  FederatedMeshLink,
  FederatedSystemRecord,
  GenerativeOperationKind,
  GenerativeSystemsSnapshot,
  MobileSwarmFormation,
  MorphologicalConstituent,
  PhaseSpaceSnapshot,
  SemanticSpacetimeLink,
  SemanticSpacetimeRelation,
  SolverFile,
  SubjectSpaceRegistration,
  SwarmConstituentState,
  SwarmVisitRecord,
  SystemCheckpointSummary,
  SystemHistoryEntry,
  SystemLifecycleStatus,
  SystemPermissionPolicy,
  UnfinishedOperationRecord,
} from '../src/types/automind.ts';
import {
  CANONICAL_AXES,
  CANONICAL_DIMENSIONS,
  DIMENSIONAL_MAPPING_RECONCILIATION,
  ESTABLISHED_FACTORIES,
  ExactMorphMirStore,
  JUT_TOPOLOGY,
  ReconciledPhaseSpaceRuntime,
  advanceStructuralDynamics,
  createFractalAddressSpace,
  createKleinNeuralSymbolicBridge,
  createKleinToolState,
  formatCanonicalAddress,
  formatContactAddress,
  getAuthorityProvenance,
  runStructuralAnalysis,
  validateCanonicalAddress,
  validateStrictAddress,
  type ExactChunkMemoryExport,
} from './generativeAuthorities/index.ts';
import { createIsolatedSandbox, verifySandboxWorkspace } from './assignmentSandbox.ts';
import { getBuiltinPrimitivesSummary } from './headlessSolver.ts';
import { morphologicalEngine } from './morphologicalEngine.ts';
import { primitiveComposer } from './primitiveComposer.ts';
import { ForbiddenError, NotFoundError } from './workspaceStore.ts';

// ---------------------------------------------------------------------------
// Safe ID & Path Confinement Helpers
// ---------------------------------------------------------------------------

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

function assertSafeId(id: string, label: string): string {
  const trimmed = String(id || '').trim();
  if (!SAFE_ID_RE.test(trimmed)) {
    throw new Error(`Invalid ${label}: must match ${SAFE_ID_RE.source}`);
  }
  return trimmed;
}

function confinePath(baseDir: string, ...segments: string[]): string {
  const root = path.resolve(baseDir);
  const target = path.resolve(root, ...segments);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`Path escapes storage boundary: ${segments.join('/')}`);
  }
  return target;
}

async function atomicWriteJson(filePath: string, payload: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const data = JSON.stringify(payload, null, 2);
  await fs.writeFile(tmpPath, data, 'utf8');
  await fs.rename(tmpPath, filePath);
}

function sha256OfString(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function stableHashInt(seedText: string): number {
  const digest = crypto.createHash('sha256').update(seedText, 'utf8').digest();
  return digest.readUInt32BE(0);
}

function estimateBytes(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Deterministic Canonical Address Derivation (Never Fabricates Missing Fields)
// ---------------------------------------------------------------------------

function buildCanonicalAddressFromContext(params: {
  gate?: number;
  line?: number;
  dimension?: CanonicalDimensionName;
  seedText: string;
  explicit?: Partial<CanonicalGenerativeAddress>;
}): CanonicalGenerativeAddress {
  const h = stableHashInt(params.seedText);
  const exp = params.explicit ?? {};
  const gate = exp.gate ?? (params.gate && params.gate >= 1 && params.gate <= 64 ? params.gate : (h % 64) + 1);
  const line = exp.line ?? (params.line && params.line >= 1 && params.line <= 6 ? params.line : ((h >>> 6) % 6) + 1);
  const dimension: CanonicalDimensionName =
    exp.dimension && CANONICAL_DIMENSIONS.includes(exp.dimension)
      ? exp.dimension
      : params.dimension ?? 'Space';
  const planetary = exp.planetary ?? ((h >>> 9) % 13) + 1;
  const color = exp.color ?? ((h >>> 13) % 6) + 1;
  const tone = exp.tone ?? ((h >>> 16) % 6) + 1;
  const base = exp.base ?? ((h >>> 19) % 5) + 1;
  const degree =
    exp.degree ?? {
      band: ((h >>> 22) % 5) + 1,
      subdivision: ((h >>> 25) % 29) + 1,
      structure: '5-of-29' as const,
    };
  const minute = exp.minute ?? (h % 60);
  const second = exp.second ?? ((h >>> 4) % 60);
  const arcAxis =
    exp.arcAxis ?? {
      arcUnit: ((h >>> 8) % 99) + 1,
      axis: CANONICAL_AXES[(h >>> 15) % CANONICAL_AXES.length],
    };
  const zodiac = exp.zodiac ?? ((h >>> 17) % 12) + 1;
  const house = exp.house ?? ((h >>> 21) % 12) + 1;

  const addr: CanonicalGenerativeAddress = {
    planetary,
    dimension,
    gate,
    line,
    color,
    tone,
    base,
    degree,
    minute,
    second,
    arcAxis,
    zodiac,
    house,
  };
  validateCanonicalAddress(addr);
  validateStrictAddress(addr, { requireComplete: true });
  return addr;
}

// ---------------------------------------------------------------------------
// Persisted Registry & MorphMir Checkpoint Schemas
// ---------------------------------------------------------------------------

interface PersistedRegistryFile {
  schema: 'automind.generative-systems-registry.v1';
  updatedAt: string;
  systems: Array<Omit<FederatedSystemRecord, 'activeRuntime' | 'inMemoryLoaded'>>;
  meshLinks: FederatedMeshLink[];
  swarms: Array<Omit<MobileSwarmFormation, 'inMemoryLoaded'>>;
}

interface MorphMirCheckpointEnvelope {
  schema: 'automind.morphmir-checkpoint.v1';
  systemId: string;
  versionId: string;
  label: string;
  createdAt: string;
  manifestAddress: string;
  stateSha256: string;
  chunkStore: ExactChunkMemoryExport;
}

interface SystemCheckpointPayload {
  schema: 'automind.system-state-payload.v1';
  systemId: string;
  name: string;
  purpose: string;
  occasion: string;
  canonicalAddress: CanonicalGenerativeAddress;
  canonicalCode: string;
  subjectId: string;
  constituentIds: string[];
  constituentVersions: Record<string, string>;
  sstLinks: SemanticSpacetimeLink[];
  phaseSpace: PhaseSpaceSnapshot;
  runtime: ActiveSystemRuntimePayload;
  history: SystemHistoryEntry[];
}

interface SwarmCheckpointPayload {
  schema: 'automind.swarm-state-payload.v1';
  swarmId: string;
  name: string;
  purpose: string;
  occasion: string;
  subjectId: string;
  canonicalAddress: CanonicalGenerativeAddress;
  currentSystemId: string | null;
  constituents: SwarmConstituentState[];
  visitHistory: SwarmVisitRecord[];
  kleinReceipts: Array<Record<string, unknown>>;
}

// ---------------------------------------------------------------------------
// Real Callable Adapters for the 4 Established Factory Authorities
// (Tool Factory, Neural Net Maker, Model Maker, Foundry — never a 5th factory)
// ---------------------------------------------------------------------------

function executeToolFactoryAdapter(
  toolId: string,
  input: Record<string, unknown>,
  kleinToolState: ReturnType<typeof createKleinToolState>
): Record<string, unknown> {
  const builtins = getBuiltinPrimitivesSummary();
  const composed = primitiveComposer.listStoredPrimitives();
  const text = String(input.text ?? input.intent ?? '');
  const structural = text ? runStructuralAnalysis(text, { view: 'being' }) : null;
  const result = {
    factory: 'tool-factory' as const,
    toolId,
    availableBuiltinPrimitives: builtins.length,
    availableComposedCapabilities: composed.length,
    structuralStatus: structural ? (structural.space as Record<string, unknown>)?.status ?? 'analyzed' : 'idle',
    inputEcho: input,
    executedAt: new Date().toISOString(),
  };
  kleinToolState.record(toolId, input, { output: result, accepted: true });
  return result;
}

function executeNeuralNetMakerAdapter(
  input: Record<string, unknown>,
  kleinToolState: ReturnType<typeof createKleinToolState>
): Record<string, unknown> {
  const layers = Math.max(1, Math.min(8, Number(input.layers ?? 3)));
  const width = Math.max(2, Math.min(32, Number(input.width ?? 4)));
  const seed = stableHashInt(JSON.stringify(input));
  const weights: number[][] = [];
  for (let l = 0; l < layers; l++) {
    const row: number[] = [];
    for (let w = 0; w < width; w++) {
      const val = (((seed + l * 31 + w * 17) % 1000) / 500) - 1;
      row.push(Number(val.toFixed(4)));
    }
    weights.push(row);
  }
  // Forward pass verification over unit stimulus
  const stimulus = Array.from({ length: width }, (_, i) => Number(((i + 1) / width).toFixed(4)));
  const activations = weights.map((row) =>
    Number(Math.tanh(row.reduce((acc, w, idx) => acc + w * stimulus[idx], 0)).toFixed(4))
  );
  const artifact = {
    factory: 'neural-net-maker' as const,
    architecture: { layers, width, activation: 'tanh' },
    weights,
    verifiedForwardPass: { stimulus, activations },
    weightDigest: sha256OfString(JSON.stringify(weights)).slice(0, 16),
  };
  kleinToolState.record('neural-net-maker', input, { output: artifact, accepted: true });
  return artifact;
}

function executeModelMakerAdapter(
  input: Record<string, unknown>,
  kleinToolState: ReturnType<typeof createKleinToolState>
): Record<string, unknown> {
  const modelName = String(input.name ?? 'contextual-state-model');
  const features = Array.isArray(input.features) ? input.features.map(Number).filter(Number.isFinite) : [1, 2, 3, 4];
  const normalized = features.length ? features : [1, 2, 3, 4];
  const norm = Math.sqrt(normalized.reduce((s, v) => s + v * v, 0)) || 1;
  const parameters = normalized.map((v) => Number((v / norm).toFixed(5)));
  const payloadBytes = new TextEncoder().encode(JSON.stringify({ modelName, parameters }));
  const mm = new ExactMorphMirStore();
  const manifest = mm.storeBytes(`${modelName}.model.json`, payloadBytes);
  const artifact = {
    factory: 'model-maker' as const,
    modelName,
    parameters,
    morphMirManifest: manifest.address,
    sha256: manifest.sha256,
    byteLength: manifest.byteLength,
  };
  kleinToolState.record('model-maker', input, { output: artifact, accepted: true });
  return artifact;
}

async function executeFoundryAdapter(
  input: Record<string, unknown>,
  kleinToolState: ReturnType<typeof createKleinToolState>
): Promise<Record<string, unknown>> {
  const moduleName = String(input.name ?? 'foundry-module').replace(/[^a-zA-Z0-9_-]/g, '_');
  const exportValue = String(input.purpose ?? 'contextual-foundry-artifact');
  const files: SolverFile[] = [
    {
      path: 'foundry.mjs',
      content: `export const MODULE_NAME = ${JSON.stringify(moduleName)};\nexport function describeModule() {\n  return { name: MODULE_NAME, purpose: ${JSON.stringify(exportValue)}, verified: true };\n}\n`,
    },
    {
      path: 'foundry.test.mjs',
      content: `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { describeModule } from './foundry.mjs';\ntest('foundry module executes', () => {\n  const out = describeModule();\n  assert.equal(out.verified, true);\n  assert.equal(out.name, ${JSON.stringify(moduleName)});\n});\n`,
    },
  ];
  const sandbox = await createIsolatedSandbox(files);
  try {
    const verification = await verifySandboxWorkspace(sandbox.sandboxDir, files, 'test');
    const artifact = {
      factory: 'foundry' as const,
      moduleName,
      sandboxVerified: verification.ok,
      testsPassed: verification.testsPassed ?? 0,
      testsTotal: verification.testsTotal ?? 0,
      files,
    };
    kleinToolState.record('foundry', input, { output: artifact, accepted: verification.ok });
    return artifact;
  } finally {
    await sandbox.cleanup();
  }
}

// ---------------------------------------------------------------------------
// Main Engine: GenerativeSystemsEngine
// ---------------------------------------------------------------------------

export class GenerativeSystemsEngine {
  private readonly dataDir: string;
  private readonly registryPath: string;
  private readonly checkpointsDir: string;
  private readonly swarmCheckpointsDir: string;

  private systems = new Map<string, Omit<FederatedSystemRecord, 'activeRuntime' | 'inMemoryLoaded'>>();
  private activeRuntimes = new Map<string, ActiveSystemRuntimePayload>();
  private phaseRuntimes = new Map<string, ReconciledPhaseSpaceRuntime>();
  private kleinToolStates = new Map<string, ReturnType<typeof createKleinToolState>>();
  private meshLinks = new Map<string, FederatedMeshLink>();

  private swarms = new Map<string, Omit<MobileSwarmFormation, 'inMemoryLoaded'>>();
  private activeSwarmRuntimes = new Map<
    string,
    {
      kleinToolState: ReturnType<typeof createKleinToolState>;
      receipts: Array<Record<string, unknown>>;
    }
  >();

  private loaded = false;

  constructor(customDataDir?: string) {
    const baseDataDir =
      customDataDir ||
      path.resolve(process.env.AUTOMIND_DATA_DIR || path.join(process.cwd(), '.automind-data'));
    this.dataDir = path.join(baseDataDir, 'generative-systems');
    this.registryPath = path.join(this.dataDir, 'registry.json');
    this.checkpointsDir = path.join(this.dataDir, 'checkpoints');
    this.swarmCheckpointsDir = path.join(this.dataDir, 'swarm-checkpoints');
  }

  public async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    await fs.mkdir(this.checkpointsDir, { recursive: true });
    await fs.mkdir(this.swarmCheckpointsDir, { recursive: true });
    if (fsSync.existsSync(this.registryPath)) {
      try {
        const raw = await fs.readFile(this.registryPath, 'utf8');
        const parsed = JSON.parse(raw) as PersistedRegistryFile;
        for (const sys of parsed.systems ?? []) {
          // After a cold process restart, previously active systems have no in-memory runtime
          // until reconstructed on demand — their checkpoints remain intact on disk!
          const normalizedLifecycle: SystemLifecycleStatus =
            sys.lifecycle === 'active' || sys.lifecycle === 'partially-instantiated'
              ? 'suspended-offloaded'
              : sys.lifecycle;
          this.systems.set(sys.id, { ...sys, lifecycle: normalizedLifecycle });
        }
        for (const link of parsed.meshLinks ?? []) {
          this.meshLinks.set(link.id, link);
        }
        for (const swarm of parsed.swarms ?? []) {
          const normalizedLifecycle =
            swarm.lifecycle === 'active' ? 'suspended-offloaded' : swarm.lifecycle;
          this.swarms.set(swarm.id, { ...swarm, lifecycle: normalizedLifecycle });
        }
      } catch {
        // Start clean if file was empty or uninitialized
      }
    }
    this.loaded = true;
  }

  private async persistRegistry(): Promise<void> {
    const payload: PersistedRegistryFile = {
      schema: 'automind.generative-systems-registry.v1',
      updatedAt: new Date().toISOString(),
      systems: [...this.systems.values()],
      meshLinks: [...this.meshLinks.values()],
      swarms: [...this.swarms.values()],
    };
    await atomicWriteJson(this.registryPath, payload);
  }

  private getOrCreateKleinToolState(systemId: string): ReturnType<typeof createKleinToolState> {
    const existing = this.kleinToolStates.get(systemId);
    if (existing) return existing;
    const created = createKleinToolState([
      { id: 'tool-factory', capabilities: ['primitive-dispatch', 'structural-analysis'] },
      { id: 'neural-net-maker', capabilities: ['neural.build'] },
      { id: 'model-maker', capabilities: ['model.train'] },
      { id: 'foundry', capabilities: ['foundry.build'] },
    ]);
    this.kleinToolStates.set(systemId, created);
    return created;
  }

  // -------------------------------------------------------------------------
  // Authorization & Privacy Boundary Checks (Canonical Base Boundary)
  // -------------------------------------------------------------------------

  private isAuthorized(
    policy: SystemPermissionPolicy,
    actorAgentId: string,
    actorSubjectId?: string | null,
    action: 'inspect' | 'mutate' | 'reconstruct' | 'swarm-visit' | 'contribute' | 'wake' = 'inspect'
  ): boolean {
    if (actorAgentId === policy.ownerAgentId) return true;
    if (actorSubjectId && actorSubjectId === policy.ownerSubjectId) return true;
    const agentListed = policy.authorizedAgentIds.includes(actorAgentId);
    const subjectListed = Boolean(actorSubjectId && policy.authorizedSubjectIds.includes(actorSubjectId));
    const participantAuthorized = agentListed || subjectListed;
    if (!participantAuthorized) return false;
    if (action === 'swarm-visit') return policy.allowSwarmVisit;
    if (action === 'contribute') return policy.allowContribution;
    if (action === 'wake') return policy.allowWakeOnDemand;
    if (action === 'mutate') return policy.allowContribution;
    return true;
  }

  private sanitizeSystemForCaller(
    sys: Omit<FederatedSystemRecord, 'activeRuntime' | 'inMemoryLoaded'>,
    actorAgentId: string,
    actorSubjectId?: string | null
  ): FederatedSystemRecord {
    const authorized = this.isAuthorized(sys.permissions, actorAgentId, actorSubjectId, 'inspect');
    const inMemoryLoaded = this.activeRuntimes.has(sys.id);
    if (!authorized) {
      // Privacy/contact boundary from canonical-address-code.js:
      // External discovery sees ONLY contactCode (up to Base) and NO private state or runtime payload!
      const redactedAddress: CanonicalGenerativeAddress = {
        ...sys.canonicalAddress,
        degree: 0,
        minute: 0,
        second: 0,
        arcAxis: { arcUnit: 1, axis: 'Vertical' },
        zodiac: 1,
        house: 1,
      };
      return {
        ...sys,
        canonicalAddress: redactedAddress,
        canonicalCode: `${sys.contactCode}.[REDACTED-BELOW-BASE]`,
        inMemoryLoaded,
        activeRuntime: undefined,
      };
    }

    const runtime = this.activeRuntimes.get(sys.id);
    const isOwner =
      actorAgentId === sys.permissions.ownerAgentId ||
      (actorSubjectId != null && actorSubjectId === sys.permissions.ownerSubjectId);

    const safeRuntime = runtime
      ? {
          ...runtime,
          privateState:
            isOwner || sys.permissions.allowPrivateStateExport
              ? structuredClone(runtime.privateState)
              : { redacted: true, reason: 'private-state-boundary-enforced' },
        }
      : undefined;

    return {
      ...sys,
      inMemoryLoaded,
      activeRuntime: safeRuntime,
    };
  }

  // -------------------------------------------------------------------------
  // 1. Snapshot / Discovery
  // -------------------------------------------------------------------------

  public async getSnapshot(
    actorAgentId: string,
    actorSubjectId?: string | null
  ): Promise<GenerativeSystemsSnapshot> {
    await this.ensureLoaded();
    const provenance = getAuthorityProvenance();
    const visibleSystems: FederatedSystemRecord[] = [];
    for (const sys of this.systems.values()) {
      const canSee =
        sys.permissions.visibility === 'federated' ||
        this.isAuthorized(sys.permissions, actorAgentId, actorSubjectId, 'inspect');
      if (canSee) {
        visibleSystems.push(this.sanitizeSystemForCaller(sys, actorAgentId, actorSubjectId));
      }
    }

    let activeInMemoryBytes = 0;
    for (const rt of this.activeRuntimes.values()) {
      activeInMemoryBytes += rt.estimatedMemoryBytes;
    }

    const swarms: MobileSwarmFormation[] = [...this.swarms.values()].map((s) => ({
      ...s,
      inMemoryLoaded: this.activeSwarmRuntimes.has(s.id),
    }));

    return {
      sourceAuthority: {
        repository: provenance.sourceRepository,
        commit: provenance.sourceCommit,
        vendoredFileCount: provenance.fileCount,
        establishedFactories: [...ESTABLISHED_FACTORIES],
        dimensionalReconciliation: DIMENSIONAL_MAPPING_RECONCILIATION,
      },
      systems: visibleSystems,
      meshLinks: [...this.meshLinks.values()],
      swarms,
      stats: {
        totalSystems: visibleSystems.length,
        activeSystems: visibleSystems.filter((s) => s.lifecycle === 'active').length,
        partiallyInstantiatedSystems: visibleSystems.filter(
          (s) => s.lifecycle === 'partially-instantiated'
        ).length,
        dormantOffloadedSystems: visibleSystems.filter(
          (s) => s.lifecycle === 'suspended-offloaded'
        ).length,
        dissolvedSystems: visibleSystems.filter((s) => s.lifecycle === 'dissolved').length,
        activeInMemoryBytes,
        totalCheckpoints: visibleSystems.reduce((sum, s) => sum + s.checkpoints.length, 0),
        totalSwarms: swarms.length,
        totalMeshLinks: this.meshLinks.size,
      },
    };
  }

  public async getSystem(
    systemId: string,
    actorAgentId: string,
    actorSubjectId?: string | null
  ): Promise<FederatedSystemRecord> {
    await this.ensureLoaded();
    const id = assertSafeId(systemId, 'systemId');
    const sys = this.systems.get(id);
    if (!sys) throw new NotFoundError(`System "${id}" not found`);
    if (
      sys.permissions.visibility === 'private' &&
      !this.isAuthorized(sys.permissions, actorAgentId, actorSubjectId, 'inspect')
    ) {
      throw new ForbiddenError(`Agent "${actorAgentId}" is not authorized to access system "${id}"`);
    }
    return this.sanitizeSystemForCaller(sys, actorAgentId, actorSubjectId);
  }

  // -------------------------------------------------------------------------
  // 2. Phase Space & Structural Dynamics Helper
  // -------------------------------------------------------------------------

  private computePhaseSpaceSnapshot(params: {
    systemId: string;
    seed: number;
    vector: number[];
    subject: SubjectSpaceRegistration;
    purpose: string;
    occasion: string;
    structuralTensor?: number[][];
  }): PhaseSpaceSnapshot {
    let runtime = this.phaseRuntimes.get(params.systemId);
    if (!runtime) {
      runtime = new ReconciledPhaseSpaceRuntime(params.seed, 0);
      this.phaseRuntimes.set(params.systemId, runtime);
    }

    const composed = runtime.compose(
      { vector: params.vector },
      {
        subjectId: params.subject.id,
        purpose: params.purpose,
        occasion: params.occasion,
      }
    );

    const projections = params.subject.dimensionalProjections;
    const weightOf = (axis: 'signal' | 'form' | 'kinetics' | 'relation') =>
      Math.max(1, projections.find((p) => p.axis === axis)?.weight ?? 1);

    const vLen = composed.finalState.vector.length;
    const baseVec = composed.finalState.vector.length >= 2 ? composed.finalState.vector.slice(0, 4) : [1, 2, 3, 4];
    const vectors = {
      M: baseVec.map((x, i) => Number((x * (weightOf('signal') / 10) + (i + 1)).toFixed(4))),
      E: baseVec.map((x, i) => Number((x * (weightOf('form') / 10) + (i + 2)).toFixed(4))),
      B: baseVec.map((x, i) => Number((x * (weightOf('relation') / 10) + (i + 3)).toFixed(4))),
      I: baseVec.map((x, i) => Number((x * (weightOf('kinetics') / 10) + (i + 4)).toFixed(4))),
    };

    // Explicit caller/system-selected 4x4 coupling tensor (never fabricating a universal JUT equation!)
    const tensor = params.structuralTensor ?? [
      [1, 0.25, 0, 0.5],
      [0.25, 1, 0.5, 0],
      [0, 0.5, 1, 0.25],
      [0.5, 0, 0.25, 1],
    ];
    const openEdges = JUT_TOPOLOGY.relations.map((r) => r.id);
    const dynamics = advanceStructuralDynamics({
      vectors,
      tensor,
      activeFields: ['M', 'E', 'B', 'I'],
      openEdges,
      readout: { MI: 1, EB: 1 },
    });

    return {
      seed: params.seed,
      tick: composed.tick,
      currentVector: vLen > 0 ? composed.finalState.vector : baseVec,
      lastStageOrder: composed.trace.map((t) => t.stage),
      lastAddress: composed.finalState.address,
      reconciledProjection: composed.reconciledProjection,
      donorProjection: composed.donorProjection,
      structuralDynamics: {
        vectors: {
          M: dynamics.vectors.M ?? vectors.M,
          E: dynamics.vectors.E ?? vectors.E,
          B: dynamics.vectors.B ?? vectors.B,
          I: dynamics.vectors.I ?? vectors.I,
        },
        tensor,
        openEdges,
        emergentP: dynamics.P.value,
        readoutStatus: dynamics.P.status,
      },
    };
  }

  // -------------------------------------------------------------------------
  // 3. Generative System Assembly (Relative to Human Subject in Space + Purpose + Occasion)
  // -------------------------------------------------------------------------

  private async resolveSubject(subjectId?: string): Promise<SubjectSpaceRegistration> {
    const subjects = morphologicalEngine.listSubjects();
    if (subjectId) {
      const found = subjects.find((s) => s.id === subjectId);
      if (found) return found;
    }
    if (subjects.length > 0) return subjects[0];
    // Register a deterministic baseline Human Subject in Space if none exists yet
    return morphologicalEngine.registerSubject({
      displayName: 'Primary Operator (Space)',
      birthDate: '1990-06-15',
      birthTime: '14:30',
      birthLocation: 'Studio Space',
    });
  }

  private selectContextualConstituents(params: {
    subject: SubjectSpaceRegistration;
    allConstituents: MorphologicalConstituent[];
    purpose: string;
    occasion: string;
    explicitIds?: string[];
  }): MorphologicalConstituent[] {
    const excluded = new Set(params.subject.agencyPolicy.excludedConstituentIds);
    const activePool = params.allConstituents.filter((c) => c.active && !excluded.has(c.id));

    if (params.explicitIds && params.explicitIds.length > 0) {
      const wanted = new Set(params.explicitIds);
      const picked = activePool.filter((c) => wanted.has(c.id));
      if (picked.length > 0) return picked;
    }

    const subjectGates = new Set(params.subject.chart.activeGates);
    const occasionTokens = `${params.purpose} ${params.occasion}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);

    // Bantu concord & positional compatibility scoring (NOT generic similarity alone):
    // 1. Harmonic/Direct Gate resonance with Human Subject's Space chart
    // 2. Dimensional axis alignment relative to the Subject's 4 contributing dimensions
    // 3. Bantu verbal extension compatibility with the occasion's operational posture
    const desiredExtensions = new Set<BantuVerbalExtension>();
    const lowerOcc = `${params.purpose} ${params.occasion}`.toLowerCase();
    if (/research|analy|paper|study|notebook|evidence/.test(lowerOcc)) {
      desiredExtensions.add('stative');
      desiredExtensions.add('applicative');
    }
    if (/build|app|code|repair|compile|assemble|foundry/.test(lowerOcc)) {
      desiredExtensions.add('causative');
      desiredExtensions.add('stative');
    }
    if (/creat|music|image|world|grove|art|story/.test(lowerOcc)) {
      desiredExtensions.add('applicative');
      desiredExtensions.add('reciprocal');
    }
    if (/collab|mesh|federat|swarm|resonance|team/.test(lowerOcc)) {
      desiredExtensions.add('reciprocal');
      desiredExtensions.add('passive');
    }
    if (desiredExtensions.size === 0) desiredExtensions.add('applicative');

    const axisWeights = new Map<string, number>(
      params.subject.dimensionalProjections.map((p) => [p.axis, p.weight])
    );

    const ranked = activePool.map((c) => {
      let score = 0;
      // Positional Gate agreement with Subject
      for (const g of c.gates) {
        if (subjectGates.has(g)) score += 18;
      }
      // 4-dimensional relative weight
      score += (axisWeights.get(c.axis) ?? 1) * 2;
      // Bantu verbal extension compatibility
      for (const ext of c.extensions) {
        if (desiredExtensions.has(ext)) score += 14;
      }
      // Acquired morphological lineage richness
      score += Math.min(20, c.acquiredProperties.length * 4);
      // Occasion/purpose structural binding
      const haystack = `${c.name} ${c.kind} ${c.rootConcord} ${c.axis}`.toLowerCase();
      for (const tok of occasionTokens) {
        if (haystack.includes(tok)) score += 9;
      }
      // Deterministic contextual tiebreak so different occasions select distinct complements
      const tie = stableHashInt(`${params.subject.id}|${params.occasion}|${params.purpose}|${c.id}`) % 11;
      return { constituent: c, score: score + tie };
    });

    ranked.sort((a, b) => b.score - a.score);

    // Ensure dimensional diversity across the 4 contributing dimensions (signal, form, kinetics, relation)
    const selected: MorphologicalConstituent[] = [];
    const seenIds = new Set<string>();
    for (const axis of ['signal', 'form', 'kinetics', 'relation'] as const) {
      const topForAxis = ranked.find((r) => r.constituent.axis === axis && !seenIds.has(r.constituent.id));
      if (topForAxis) {
        selected.push(topForAxis.constituent);
        seenIds.add(topForAxis.constituent.id);
      }
    }
    for (const r of ranked) {
      if (selected.length >= 8) break;
      if (!seenIds.has(r.constituent.id)) {
        selected.push(r.constituent);
        seenIds.add(r.constituent.id);
      }
    }
    return selected;
  }

  private synthesizeExecutableSystemFiles(params: {
    systemId: string;
    name: string;
    purpose: string;
    occasion: string;
    operationKind: GenerativeOperationKind;
    subject: SubjectSpaceRegistration;
    canonicalCode: string;
    contactCode: string;
    constituents: MorphologicalConstituent[];
    phaseSpace: PhaseSpaceSnapshot;
  }): SolverFile[] {
    const manifestObj = {
      systemId: params.systemId,
      name: params.name,
      purpose: params.purpose,
      occasion: params.occasion,
      operationKind: params.operationKind,
      subjectSpace: {
        id: params.subject.id,
        displayName: params.subject.displayName,
        positionIndex: 5,
        humanDesignType: params.subject.chart.type,
        authority: params.subject.chart.authority,
        activeGates: params.subject.chart.activeGates.slice(0, 12),
      },
      contactCode: params.contactCode,
      constituents: params.constituents.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        axis: c.axis,
        bantuConcord: c.rootConcord,
        extensions: c.extensions,
        gates: c.gates,
      })),
      phaseSpace: {
        seed: params.phaseSpace.seed,
        tick: params.phaseSpace.tick,
        lastAddress: params.phaseSpace.lastAddress,
        emergentP: params.phaseSpace.structuralDynamics.emergentP,
      },
    };

    const indexCode = `// Contextually assembled computational system — Human occupies Space (Position 5)
// Operation kind: ${params.operationKind}
export const SYSTEM_MANIFEST = ${JSON.stringify(manifestObj, null, 2)};

export function executeSystemPipeline(input = {}) {
  const contributions = SYSTEM_MANIFEST.constituents.map((c, idx) => ({
    constituentId: c.id,
    name: c.name,
    axis: c.axis,
    bantuConcord: c.bantuConcord,
    stepOrder: idx + 1,
    activeForOccasion: SYSTEM_MANIFEST.occasion,
  }));
  return {
    ok: true,
    systemId: SYSTEM_MANIFEST.systemId,
    name: SYSTEM_MANIFEST.name,
    subjectName: SYSTEM_MANIFEST.subjectSpace.displayName,
    occasion: SYSTEM_MANIFEST.occasion,
    purpose: SYSTEM_MANIFEST.purpose,
    operationKind: SYSTEM_MANIFEST.operationKind,
    contactCode: SYSTEM_MANIFEST.contactCode,
    constituentCount: contributions.length,
    contributions,
    emergentP: SYSTEM_MANIFEST.phaseSpace.emergentP,
    inputEcho: input,
  };
}
`;

    const testCode = `import test from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEM_MANIFEST, executeSystemPipeline } from './index.mjs';

test('assembled system binds human in Space (pos 5) and executes contextual pipeline', () => {
  assert.equal(SYSTEM_MANIFEST.subjectSpace.positionIndex, 5);
  assert.equal(SYSTEM_MANIFEST.occasion, ${JSON.stringify(params.occasion)});
  const out = executeSystemPipeline({ probe: 'verify' });
  assert.equal(out.ok, true);
  assert.equal(out.systemId, ${JSON.stringify(params.systemId)});
  assert.ok(out.constituentCount >= 1);
  assert.ok(Array.isArray(out.emergentP) && out.emergentP.length >= 2);
});
`;

    return [
      { path: 'manifest.json', content: JSON.stringify(manifestObj, null, 2) + '\n' },
      { path: 'index.mjs', content: indexCode },
      { path: 'system.test.mjs', content: testCode },
    ];
  }

  public async assembleGenerativeSystem(params: {
    name: string;
    purpose: string;
    occasion: string;
    subjectId?: string;
    actorAgentId: string;
    visibility?: 'private' | 'federated';
    authorizedAgentIds?: string[];
    authorizedSubjectIds?: string[];
    allowSwarmVisit?: boolean;
    allowContribution?: boolean;
    allowWakeOnDemand?: boolean;
    constituentIds?: string[];
    initialAppState?: Record<string, unknown>;
    initialPrivateState?: Record<string, unknown>;
    unfinishedOperations?: Array<{
      title: string;
      stepIndex?: number;
      totalSteps?: number;
      continuationCursor?: string;
      pendingPayload?: Record<string, unknown>;
    }>;
    canonicalAddress?: Partial<CanonicalGenerativeAddress>;
    operationKind?: 'generative-formation' | 'recomposition';
    verifyInSandbox?: boolean;
  }): Promise<FederatedSystemRecord> {
    await this.ensureLoaded();
    const subject = await this.resolveSubject(params.subjectId);
    const allConstituents = morphologicalEngine.collectLiveSystemConstituents();

    const selected = this.selectContextualConstituents({
      subject,
      allConstituents,
      purpose: params.purpose,
      occasion: params.occasion,
      explicitIds: params.constituentIds,
    });

    const systemId = `sys-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const primaryGate = subject.chart.activeGates[0] ?? 1;
    const primaryLine = subject.chart.activations[0]?.line ?? 1;

    const canonicalAddress = buildCanonicalAddressFromContext({
      gate: primaryGate,
      line: primaryLine,
      dimension: 'Space',
      seedText: `${systemId}|${subject.id}|${params.name}|${params.purpose}|${params.occasion}`,
      explicit: params.canonicalAddress,
    });
    const canonicalCode = formatCanonicalAddress(canonicalAddress);
    const contactCode = formatContactAddress(canonicalAddress);

    const seed = stableHashInt(`${subject.id}|${params.purpose}|${params.occasion}|${canonicalCode}`);
    const initialVector = [
      subject.chart.activeGates.length || 4,
      selected.length || 2,
      (seed % 17) + 1,
      ((seed >>> 5) % 13) + 1,
    ];

    const phaseSpace = this.computePhaseSpaceSnapshot({
      systemId,
      seed,
      vector: initialVector,
      subject,
      purpose: params.purpose,
      occasion: params.occasion,
    });

    const sstLinks: SemanticSpacetimeLink[] = selected.map((c, idx) => ({
      id: `sst-${systemId}-${idx}`,
      fromId: subject.id,
      fromAddress: subject.ontologicalAddress,
      toId: c.id,
      toAddress: c.ontologicalAddress,
      relation: idx === 0 ? 'CONTAINS' : idx % 2 === 0 ? 'EXPRESSES' : 'FOLLOWS',
      label: `${c.rootConcord} -> ${params.occasion}`,
      positionBridge: `G${c.gates[0] ?? primaryGate}/${c.rootConcord}`,
      hopDepth: 1,
      operational: true,
    }));

    const operationKind: GenerativeOperationKind = params.operationKind ?? 'generative-formation';
    const workspaceFiles = this.synthesizeExecutableSystemFiles({
      systemId,
      name: params.name,
      purpose: params.purpose,
      occasion: params.occasion,
      operationKind,
      subject,
      canonicalCode,
      contactCode,
      constituents: selected,
      phaseSpace,
    });

    let sandboxVerification: FederatedSystemRecord['sandboxVerification'];
    if (params.verifyInSandbox !== false) {
      const sandbox = await createIsolatedSandbox(workspaceFiles);
      try {
        const res = await verifySandboxWorkspace(sandbox.sandboxDir, workspaceFiles, 'test');
        sandboxVerification = {
          ok: res.ok,
          runner: res.runner,
          testsPassed: res.testsPassed,
          testsTotal: res.testsTotal,
          durationMs: res.durationMs,
          summary: res.ok
            ? `Sandbox verified ${res.testsPassed ?? 1}/${res.testsTotal ?? 1} tests for ${params.name}`
            : res.stderr || res.stdout || 'Sandbox verification failed',
        };
      } finally {
        await sandbox.cleanup();
      }
    }

    const kleinTools = this.getOrCreateKleinToolState(systemId);
    kleinTools.record(
      'foundry',
      { operation: operationKind, name: params.name, occasion: params.occasion },
      { output: { systemId, constituentCount: selected.length, sandboxVerified: sandboxVerification?.ok ?? false }, accepted: true }
    );

    const now = new Date().toISOString();
    const unfinishedOps: UnfinishedOperationRecord[] = (params.unfinishedOperations ?? []).map((u, idx) => ({
      id: `op-${Date.now().toString(36)}-${idx}`,
      title: u.title,
      stepIndex: u.stepIndex ?? 1,
      totalSteps: u.totalSteps ?? 3,
      continuationCursor: u.continuationCursor ?? `cursor:${systemId}:step-${u.stepIndex ?? 1}`,
      pendingPayload: u.pendingPayload ?? {},
      createdAt: now,
      status: 'pending',
    }));

    const runtimePayload: ActiveSystemRuntimePayload = {
      loadedConstituentIds: selected.map((c) => c.id),
      applicationState: {
        occasion: params.occasion,
        purpose: params.purpose,
        activeView: 'primary',
        ...(params.initialAppState ?? {}),
      },
      privateState: {
        ownerSubjectId: subject.id,
        privateSeedNote: `space-private:${subject.id}:${systemId}`,
        ...(params.initialPrivateState ?? {}),
      },
      runtimeDependencies: {
        node: process.version,
        authorityCommit: getAuthorityProvenance().sourceCommit.slice(0, 12),
        morphMirSchema: 'synthia.morphmir-memory.v1',
        phaseSpaceEngine: 'v2-reconciled',
      },
      unfinishedOperations: unfinishedOps,
      workspaceFiles,
      kleinToolSnapshot: kleinTools.snapshot(),
      loadedAt: now,
      estimatedMemoryBytes: 0,
    };
    runtimePayload.estimatedMemoryBytes = estimateBytes(runtimePayload);

    const constituentVersions: Record<string, string> = {};
    for (const c of selected) {
      constituentVersions[c.id] = `v${Math.max(1, c.provenance.length)}-${sha256OfString(c.ontologicalAddress).slice(0, 8)}`;
    }

    const record: Omit<FederatedSystemRecord, 'activeRuntime' | 'inMemoryLoaded'> = {
      id: systemId,
      name: params.name.trim() || `System ${systemId}`,
      purpose: params.purpose.trim(),
      occasion: params.occasion.trim(),
      operationKind,
      createdAt: now,
      updatedAt: now,
      lifecycle: 'active',
      canonicalAddress,
      canonicalCode,
      contactCode,
      subjectId: subject.id,
      subjectName: subject.displayName,
      subjectAddress: subject.ontologicalAddress,
      constituentIds: selected.map((c) => c.id),
      constituentVersions,
      sstLinks,
      fractalStateSpace: createFractalAddressSpace(2),
      phaseSpace,
      permissions: {
        ownerAgentId: params.actorAgentId,
        ownerSubjectId: subject.id,
        visibility: params.visibility ?? 'federated',
        authorizedAgentIds: [...new Set([params.actorAgentId, ...(params.authorizedAgentIds ?? [])])],
        authorizedSubjectIds: [...new Set([subject.id, ...(params.authorizedSubjectIds ?? [])])],
        allowSwarmVisit: params.allowSwarmVisit ?? true,
        allowContribution: params.allowContribution ?? true,
        allowWakeOnDemand: params.allowWakeOnDemand ?? true,
        allowPrivateStateExport: false,
      },
      checkpoints: [],
      latestCheckpointId: null,
      history: [
        {
          id: `hist-${crypto.randomBytes(4).toString('hex')}`,
          timestamp: now,
          operation: 'register',
          actorAgentId: params.actorAgentId,
          summary: `Assembled ${operationKind} "${params.name}" for ${subject.displayName} (${params.occasion}) at ${contactCode}`,
        },
      ],
      sandboxVerification,
    };

    this.systems.set(systemId, record);
    this.activeRuntimes.set(systemId, runtimePayload);

    // Capture initial lossless MorphMir checkpoint so versioned reconstruction is immediately possible
    await this.captureCheckpoint(systemId, params.actorAgentId, 'initial-assembly');
    await this.persistRegistry();
    return this.sanitizeSystemForCaller(this.systems.get(systemId)!, params.actorAgentId, subject.id);
  }

  // -------------------------------------------------------------------------
  // 4. Mutate System State & Advance Phase Space
  // -------------------------------------------------------------------------

  public async mutateSystemState(params: {
    systemId: string;
    actorAgentId: string;
    actorSubjectId?: string | null;
    applicationStatePatch?: Record<string, unknown>;
    privateStatePatch?: Record<string, unknown>;
    runtimeDependenciesPatch?: Record<string, string>;
    addUnfinishedOperation?: {
      title: string;
      stepIndex?: number;
      totalSteps?: number;
      continuationCursor?: string;
      pendingPayload?: Record<string, unknown>;
    };
    advancePhase?: boolean;
    note?: string;
  }): Promise<FederatedSystemRecord> {
    await this.ensureLoaded();
    const id = assertSafeId(params.systemId, 'systemId');
    const sys = this.systems.get(id);
    if (!sys) throw new NotFoundError(`System "${id}" not found`);
    if (!this.isAuthorized(sys.permissions, params.actorAgentId, params.actorSubjectId, 'mutate')) {
      throw new ForbiddenError(`Agent "${params.actorAgentId}" cannot mutate system "${id}"`);
    }

    let runtime = this.activeRuntimes.get(id);
    if (!runtime) {
      throw new Error(`System "${id}" is currently ${sys.lifecycle}; reconstruct it before mutating runtime state.`);
    }

    if (params.applicationStatePatch) {
      runtime.applicationState = { ...runtime.applicationState, ...params.applicationStatePatch };
    }
    if (params.privateStatePatch) {
      const isOwner =
        params.actorAgentId === sys.permissions.ownerAgentId ||
        params.actorSubjectId === sys.permissions.ownerSubjectId;
      if (!isOwner) {
        throw new ForbiddenError('Only the system owner may mutate privateState');
      }
      runtime.privateState = { ...runtime.privateState, ...params.privateStatePatch };
    }
    if (params.runtimeDependenciesPatch) {
      runtime.runtimeDependencies = { ...runtime.runtimeDependencies, ...params.runtimeDependenciesPatch };
    }
    if (params.addUnfinishedOperation) {
      runtime.unfinishedOperations.push({
        id: `op-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
        title: params.addUnfinishedOperation.title,
        stepIndex: params.addUnfinishedOperation.stepIndex ?? 1,
        totalSteps: params.addUnfinishedOperation.totalSteps ?? 4,
        continuationCursor:
          params.addUnfinishedOperation.continuationCursor ??
          `cursor:${id}:${runtime.unfinishedOperations.length + 1}`,
        pendingPayload: params.addUnfinishedOperation.pendingPayload ?? {},
        createdAt: new Date().toISOString(),
        status: 'pending',
      });
    }

    if (params.advancePhase) {
      const subject = await this.resolveSubject(sys.subjectId);
      const nextVec = sys.phaseSpace.currentVector.map((v, i) => Number((v + 0.5 * (i + 1)).toFixed(4)));
      sys.phaseSpace = this.computePhaseSpaceSnapshot({
        systemId: id,
        seed: sys.phaseSpace.seed,
        vector: nextVec,
        subject,
        purpose: sys.purpose,
        occasion: sys.occasion,
        structuralTensor: sys.phaseSpace.structuralDynamics.tensor,
      });
    }

    runtime.kleinToolSnapshot = this.getOrCreateKleinToolState(id).snapshot();
    runtime.estimatedMemoryBytes = estimateBytes(runtime);
    sys.updatedAt = new Date().toISOString();
    sys.history.push({
      id: `hist-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: sys.updatedAt,
      operation: params.advancePhase ? 'phase-step' : 'mutate',
      actorAgentId: params.actorAgentId,
      summary: params.note || `Updated runtime state (unfinished ops: ${runtime.unfinishedOperations.length}, phase tick: ${sys.phaseSpace.tick})`,
    });

    await this.persistRegistry();
    return this.sanitizeSystemForCaller(sys, params.actorAgentId, params.actorSubjectId);
  }

  // -------------------------------------------------------------------------
  // 5. Lossless MorphMir Checkpointing, Suspend/Offload, Dissolution & Exact Reconstruction
  // -------------------------------------------------------------------------

  public async captureCheckpoint(
    systemId: string,
    actorAgentId: string,
    label = 'checkpoint'
  ): Promise<SystemCheckpointSummary> {
    await this.ensureLoaded();
    const id = assertSafeId(systemId, 'systemId');
    const sys = this.systems.get(id);
    if (!sys) throw new NotFoundError(`System "${id}" not found`);
    if (!this.isAuthorized(sys.permissions, actorAgentId, null, 'reconstruct')) {
      throw new ForbiddenError(`Agent "${actorAgentId}" cannot checkpoint system "${id}"`);
    }
    const runtime = this.activeRuntimes.get(id);
    if (!runtime) {
      throw new Error(`System "${id}" has no active runtime in memory to checkpoint`);
    }

    const versionId = `chk-v${sys.checkpoints.length + 1}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const createdAt = new Date().toISOString();
    const payload: SystemCheckpointPayload = {
      schema: 'automind.system-state-payload.v1',
      systemId: id,
      name: sys.name,
      purpose: sys.purpose,
      occasion: sys.occasion,
      canonicalAddress: sys.canonicalAddress,
      canonicalCode: sys.canonicalCode,
      subjectId: sys.subjectId,
      constituentIds: [...sys.constituentIds],
      constituentVersions: { ...sys.constituentVersions },
      sstLinks: structuredClone(sys.sstLinks),
      phaseSpace: structuredClone(sys.phaseSpace),
      runtime: structuredClone(runtime),
      history: structuredClone(sys.history),
    };

    const encodedBytes = new TextEncoder().encode(JSON.stringify(payload));
    const morphMir = new ExactMorphMirStore();
    const manifest = morphMir.storeBytes(`${id}-${versionId}.json`, encodedBytes, 16384);

    const filePath = confinePath(this.checkpointsDir, id, `${versionId}.json`);
    const envelope: MorphMirCheckpointEnvelope = {
      schema: 'automind.morphmir-checkpoint.v1',
      systemId: id,
      versionId,
      label,
      createdAt,
      manifestAddress: manifest.address,
      stateSha256: manifest.sha256,
      chunkStore: morphMir.exportSnapshot(),
    };
    await atomicWriteJson(filePath, envelope);

    const summary: SystemCheckpointSummary = {
      versionId,
      createdAt,
      label,
      manifestAddress: manifest.address,
      stateSha256: manifest.sha256,
      chunkCount: manifest.chunkCount,
      byteLength: manifest.byteLength,
      phaseTick: sys.phaseSpace.tick,
      unfinishedCount: runtime.unfinishedOperations.length,
      constituentCount: sys.constituentIds.length,
      filePath,
    };

    sys.checkpoints.push(summary);
    sys.latestCheckpointId = versionId;
    sys.updatedAt = createdAt;
    sys.history.push({
      id: `hist-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: createdAt,
      operation: 'checkpoint',
      actorAgentId,
      checkpointId: versionId,
      summary: `Captured MorphMir checkpoint ${versionId} (${manifest.chunkCount} chunks, sha256:${manifest.sha256.slice(0, 12)})`,
    });

    await this.persistRegistry();
    return summary;
  }

  public async suspendAndOffload(
    systemId: string,
    actorAgentId: string,
    label = 'suspend-offload'
  ): Promise<{
    system: FederatedSystemRecord;
    checkpoint: SystemCheckpointSummary;
    freedMemoryBytes: number;
  }> {
    await this.ensureLoaded();
    const id = assertSafeId(systemId, 'systemId');
    const sys = this.systems.get(id);
    if (!sys) throw new NotFoundError(`System "${id}" not found`);
    if (!this.isAuthorized(sys.permissions, actorAgentId, null, 'reconstruct')) {
      throw new ForbiddenError(`Agent "${actorAgentId}" cannot suspend/offload system "${id}"`);
    }

    const runtime = this.activeRuntimes.get(id);
    const freedMemoryBytes = runtime?.estimatedMemoryBytes ?? 0;

    let checkpoint: SystemCheckpointSummary;
    if (runtime) {
      // Mark pending operations as paused before offloading so continuation semantics are exact
      for (const op of runtime.unfinishedOperations) {
        if (op.status === 'pending' || op.status === 'resumed') {
          op.status = 'paused';
        }
      }
      checkpoint = await this.captureCheckpoint(id, actorAgentId, label);
    } else if (sys.checkpoints.length > 0) {
      checkpoint = sys.checkpoints[sys.checkpoints.length - 1];
    } else {
      throw new Error(`System "${id}" has no active runtime and no existing checkpoint`);
    }

    // GENUINELY RELEASE active runtime payload & phase runtime from RAM!
    this.activeRuntimes.delete(id);
    this.phaseRuntimes.delete(id);
    this.kleinToolStates.delete(id);

    const now = new Date().toISOString();
    sys.lifecycle = 'suspended-offloaded';
    sys.updatedAt = now;
    sys.history.push({
      id: `hist-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: now,
      operation: 'suspend-offload',
      actorAgentId,
      checkpointId: checkpoint.versionId,
      summary: `Suspended and offloaded ${freedMemoryBytes}B to ${checkpoint.manifestAddress}; system remains addressable at ${sys.contactCode}`,
    });

    await this.persistRegistry();
    return {
      system: this.sanitizeSystemForCaller(sys, actorAgentId),
      checkpoint,
      freedMemoryBytes,
    };
  }

  public async dissolveSystem(
    systemId: string,
    actorAgentId: string,
    reason = 'dissolved-preserving-history'
  ): Promise<FederatedSystemRecord> {
    await this.ensureLoaded();
    const id = assertSafeId(systemId, 'systemId');
    const sys = this.systems.get(id);
    if (!sys) throw new NotFoundError(`System "${id}" not found`);
    if (!this.isAuthorized(sys.permissions, actorAgentId, null, 'reconstruct')) {
      throw new ForbiddenError(`Agent "${actorAgentId}" cannot dissolve system "${id}"`);
    }

    if (this.activeRuntimes.has(id)) {
      await this.captureCheckpoint(id, actorAgentId, 'pre-dissolution');
      this.activeRuntimes.delete(id);
      this.phaseRuntimes.delete(id);
      this.kleinToolStates.delete(id);
    }

    const now = new Date().toISOString();
    sys.lifecycle = 'dissolved';
    sys.updatedAt = now;
    sys.history.push({
      id: `hist-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: now,
      operation: 'dissolve',
      actorAgentId,
      summary: `Dissolved active formation (${reason}); landed history (${sys.history.length} entries) and ${sys.checkpoints.length} versioned checkpoints preserved.`,
    });

    await this.persistRegistry();
    return this.sanitizeSystemForCaller(sys, actorAgentId);
  }

  public async reconstructSystem(params: {
    systemId: string;
    actorAgentId: string;
    actorSubjectId?: string | null;
    versionId?: string;
    partialConstituentIds?: string[];
  }): Promise<{
    system: FederatedSystemRecord;
    operationKind: 'exact-restoration' | 'versioned-reconstruction' | 'partial-instantiation';
    verifiedSha256: string;
    expectedSha256: string;
    exactMatch: boolean;
    restoredCheckpointVersion: string;
    manifestAddress: string;
  }> {
    await this.ensureLoaded();
    const id = assertSafeId(params.systemId, 'systemId');
    const sys = this.systems.get(id);
    if (!sys) throw new NotFoundError(`System "${id}" not found`);
    if (!this.isAuthorized(sys.permissions, params.actorAgentId, params.actorSubjectId, 'reconstruct')) {
      throw new ForbiddenError(`Agent "${params.actorAgentId}" is not authorized to reconstruct system "${id}"`);
    }

    const targetVersionId = params.versionId || sys.latestCheckpointId;
    if (!targetVersionId) {
      throw new Error(`System "${id}" has no saved MorphMir checkpoint to reconstruct`);
    }
    const checkpointMeta = sys.checkpoints.find((c) => c.versionId === targetVersionId);
    if (!checkpointMeta) {
      throw new NotFoundError(`Checkpoint "${targetVersionId}" not found for system "${id}"`);
    }

    const checkpointPath = confinePath(this.checkpointsDir, id, `${assertSafeId(targetVersionId, 'versionId')}.json`);
    const rawEnvelope = JSON.parse(await fs.readFile(checkpointPath, 'utf8')) as MorphMirCheckpointEnvelope;

    // Genuine upstream MorphMir ExactChunkMemory rebuild + SHA-256 verification!
    const restoredStore = ExactMorphMirStore.importSnapshot(rawEnvelope.chunkStore);
    const rebuilt = restoredStore.rebuild(rawEnvelope.manifestAddress);
    const exactMatch = rebuilt.sha256 === rawEnvelope.stateSha256 && rebuilt.sha256 === checkpointMeta.stateSha256;
    if (!exactMatch) {
      throw new Error(`MorphMir integrity verification failed for ${id}@${targetVersionId}`);
    }

    const decoded = JSON.parse(new TextDecoder().decode(rebuilt.bytes)) as SystemCheckpointPayload;

    const isPartial = Array.isArray(params.partialConstituentIds) && params.partialConstituentIds.length > 0;
    const isHistoricalVersion = Boolean(params.versionId && params.versionId !== sys.latestCheckpointId);
    const operationKind: 'exact-restoration' | 'versioned-reconstruction' | 'partial-instantiation' = isPartial
      ? 'partial-instantiation'
      : isHistoricalVersion
        ? 'versioned-reconstruction'
        : 'exact-restoration';

    const loadedIds = isPartial
      ? decoded.constituentIds.filter((cid) => params.partialConstituentIds!.includes(cid))
      : [...decoded.constituentIds];

    const restoredRuntime: ActiveSystemRuntimePayload = {
      ...structuredClone(decoded.runtime),
      loadedConstituentIds: loadedIds.length > 0 ? loadedIds : decoded.constituentIds.slice(0, 1),
      loadedAt: new Date().toISOString(),
    };
    for (const op of restoredRuntime.unfinishedOperations) {
      if (op.status === 'paused') op.status = 'resumed';
    }
    restoredRuntime.estimatedMemoryBytes = estimateBytes(restoredRuntime);

    // Restore exact PhaseSpaceEngine seed + tick!
    const restoredPhaseRuntime = new ReconciledPhaseSpaceRuntime(
      decoded.phaseSpace.seed,
      decoded.phaseSpace.tick
    );
    this.phaseRuntimes.set(id, restoredPhaseRuntime);
    this.activeRuntimes.set(id, restoredRuntime);

    sys.constituentIds = [...decoded.constituentIds];
    sys.constituentVersions = { ...decoded.constituentVersions };
    sys.sstLinks = structuredClone(decoded.sstLinks);
    sys.phaseSpace = structuredClone(decoded.phaseSpace);
    sys.lifecycle = isPartial ? 'partially-instantiated' : 'active';
    sys.operationKind = operationKind;
    sys.updatedAt = new Date().toISOString();

    // Landed history stays landed: append reconstruction receipt without erasing prior landed history
    sys.history.push({
      id: `hist-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: sys.updatedAt,
      operation: isPartial ? 'partial-instantiate' : 'reconstruct',
      actorAgentId: params.actorAgentId,
      checkpointId: targetVersionId,
      summary: `${operationKind} from ${rawEnvelope.manifestAddress} (sha256:${rebuilt.sha256.slice(0, 12)}, loaded ${restoredRuntime.loadedConstituentIds.length}/${sys.constituentIds.length} constituents, resumed ${restoredRuntime.unfinishedOperations.length} unfinished ops)`,
    });

    await this.persistRegistry();
    return {
      system: this.sanitizeSystemForCaller(sys, params.actorAgentId, params.actorSubjectId),
      operationKind,
      verifiedSha256: rebuilt.sha256,
      expectedSha256: rawEnvelope.stateSha256,
      exactMatch,
      restoredCheckpointVersion: targetVersionId,
      manifestAddress: rawEnvelope.manifestAddress,
    };
  }

  // -------------------------------------------------------------------------
  // 6. Federated System Mesh & Permission Boundaries
  // -------------------------------------------------------------------------

  public async updatePermissions(params: {
    systemId: string;
    actorAgentId: string;
    visibility?: 'private' | 'federated';
    authorizedAgentIds?: string[];
    authorizedSubjectIds?: string[];
    allowSwarmVisit?: boolean;
    allowContribution?: boolean;
    allowWakeOnDemand?: boolean;
    allowPrivateStateExport?: boolean;
  }): Promise<FederatedSystemRecord> {
    await this.ensureLoaded();
    const id = assertSafeId(params.systemId, 'systemId');
    const sys = this.systems.get(id);
    if (!sys) throw new NotFoundError(`System "${id}" not found`);
    if (sys.permissions.ownerAgentId !== params.actorAgentId) {
      throw new ForbiddenError(`Only owner "${sys.permissions.ownerAgentId}" can modify permissions for "${id}"`);
    }

    if (params.visibility) sys.permissions.visibility = params.visibility;
    if (Array.isArray(params.authorizedAgentIds)) {
      sys.permissions.authorizedAgentIds = [...new Set([sys.permissions.ownerAgentId, ...params.authorizedAgentIds])];
    }
    if (Array.isArray(params.authorizedSubjectIds)) {
      sys.permissions.authorizedSubjectIds = [
        ...new Set([sys.permissions.ownerSubjectId, ...params.authorizedSubjectIds]),
      ];
    }
    if (typeof params.allowSwarmVisit === 'boolean') sys.permissions.allowSwarmVisit = params.allowSwarmVisit;
    if (typeof params.allowContribution === 'boolean') sys.permissions.allowContribution = params.allowContribution;
    if (typeof params.allowWakeOnDemand === 'boolean') sys.permissions.allowWakeOnDemand = params.allowWakeOnDemand;
    if (typeof params.allowPrivateStateExport === 'boolean') {
      sys.permissions.allowPrivateStateExport = params.allowPrivateStateExport;
    }

    sys.updatedAt = new Date().toISOString();
    await this.persistRegistry();
    return this.sanitizeSystemForCaller(sys, params.actorAgentId);
  }

  public async linkSystems(params: {
    fromSystemId: string;
    toSystemId: string;
    relation: SemanticSpacetimeRelation;
    label: string;
    actorAgentId: string;
  }): Promise<FederatedMeshLink> {
    await this.ensureLoaded();
    const fromId = assertSafeId(params.fromSystemId, 'fromSystemId');
    const toId = assertSafeId(params.toSystemId, 'toSystemId');
    const fromSys = this.systems.get(fromId);
    const toSys = this.systems.get(toId);
    if (!fromSys) throw new NotFoundError(`Source system "${fromId}" not found`);
    if (!toSys) throw new NotFoundError(`Target system "${toId}" not found`);
    if (!this.isAuthorized(fromSys.permissions, params.actorAgentId, null, 'inspect')) {
      throw new ForbiddenError(`Not authorized on source system "${fromId}"`);
    }
    if (!this.isAuthorized(toSys.permissions, params.actorAgentId, null, 'inspect')) {
      throw new ForbiddenError(`Not authorized on target system "${toId}"`);
    }

    const link: FederatedMeshLink = {
      id: `mlink-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      fromSystemId: fromId,
      toSystemId: toId,
      relation: params.relation,
      label: params.label.trim() || `${fromSys.name} ${params.relation} ${toSys.name}`,
      authorizedByAgentId: params.actorAgentId,
      createdAt: new Date().toISOString(),
      invocationCount: 0,
    };
    this.meshLinks.set(link.id, link);
    await this.persistRegistry();
    return link;
  }

  public async invokeAcrossMesh(params: {
    fromSystemId: string;
    targetSystemId: string;
    actorAgentId: string;
    actorSubjectId?: string | null;
    action: string;
    payload?: Record<string, unknown>;
    autoWake?: boolean;
    partialConstituentIds?: string[];
  }): Promise<{
    ok: boolean;
    wokeDormantSystem: boolean;
    targetLifecycle: SystemLifecycleStatus;
    targetContactCode: string;
    response: Record<string, unknown>;
  }> {
    await this.ensureLoaded();
    const fromId = assertSafeId(params.fromSystemId, 'fromSystemId');
    const targetId = assertSafeId(params.targetSystemId, 'targetSystemId');
    const fromSys = this.systems.get(fromId);
    const targetSys = this.systems.get(targetId);
    if (!fromSys) throw new NotFoundError(`Source system "${fromId}" not found`);
    if (!targetSys) throw new NotFoundError(`Target system "${targetId}" not found`);

    if (!this.isAuthorized(targetSys.permissions, params.actorAgentId, params.actorSubjectId, 'inspect')) {
      throw new ForbiddenError(`Agent "${params.actorAgentId}" is denied federated invocation on "${targetId}"`);
    }

    let wokeDormantSystem = false;
    if (!this.activeRuntimes.has(targetId)) {
      if (params.autoWake === false) {
        throw new Error(`Target system "${targetId}" is dormant (${targetSys.lifecycle}) and autoWake is disabled`);
      }
      if (!this.isAuthorized(targetSys.permissions, params.actorAgentId, params.actorSubjectId, 'wake')) {
        throw new ForbiddenError(`Agent "${params.actorAgentId}" is not permitted to wake dormant system "${targetId}"`);
      }
      await this.reconstructSystem({
        systemId: targetId,
        actorAgentId: params.actorAgentId,
        actorSubjectId: params.actorSubjectId,
        partialConstituentIds: params.partialConstituentIds,
      });
      wokeDormantSystem = true;
    }

    const targetRuntime = this.activeRuntimes.get(targetId)!;
    const response: Record<string, unknown> = {
      targetSystemId: targetId,
      targetName: targetSys.name,
      action: params.action,
      occasion: targetSys.occasion,
      loadedConstituents: targetRuntime.loadedConstituentIds,
      publicApplicationStateKeys: Object.keys(targetRuntime.applicationState),
      emergentP: targetSys.phaseSpace.structuralDynamics.emergentP,
      // Private state NEVER crosses systems unless owner explicitly enables export
      privateStateShared: false,
      echoedPayload: params.payload ?? {},
    };

    const now = new Date().toISOString();
    fromSys.history.push({
      id: `hist-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: now,
      operation: 'mesh-invoke',
      actorAgentId: params.actorAgentId,
      summary: `Invoked "${params.action}" on federated system "${targetSys.name}" (${targetSys.contactCode})`,
    });
    targetSys.history.push({
      id: `hist-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: now,
      operation: 'mesh-invoke',
      actorAgentId: params.actorAgentId,
      summary: `Served "${params.action}" for federated caller "${fromSys.name}" (wokeDormant=${wokeDormantSystem})`,
    });

    for (const link of this.meshLinks.values()) {
      if (link.fromSystemId === fromId && link.toSystemId === targetId) {
        link.invocationCount += 1;
      }
    }

    await this.persistRegistry();
    return {
      ok: true,
      wokeDormantSystem,
      targetLifecycle: targetSys.lifecycle,
      targetContactCode: targetSys.contactCode,
      response,
    };
  }

  // -------------------------------------------------------------------------
  // 7. Mobile & Composable Swarms (Preserving the 4 Established Factories)
  // -------------------------------------------------------------------------

  public async formSwarm(params: {
    name: string;
    purpose: string;
    occasion: string;
    subjectId?: string;
    actorAgentId: string;
    constituentIds?: string[];
    parentSwarmId?: string | null;
  }): Promise<MobileSwarmFormation> {
    await this.ensureLoaded();
    const subject = await this.resolveSubject(params.subjectId);
    const allConstituents = morphologicalEngine.collectLiveSystemConstituents();

    const selected = this.selectContextualConstituents({
      subject,
      allConstituents,
      purpose: params.purpose,
      occasion: params.occasion,
      explicitIds: params.constituentIds,
    });

    const swarmId = `swarm-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const canonicalAddress = buildCanonicalAddressFromContext({
      gate: subject.chart.activeGates[0] ?? 1,
      line: subject.chart.activations[0]?.line ?? 1,
      dimension: 'Movement',
      seedText: `${swarmId}|${subject.id}|${params.name}|${params.purpose}|${params.occasion}`,
    });
    const canonicalCode = formatCanonicalAddress(canonicalAddress);
    const contactCode = formatContactAddress(canonicalAddress);

    const parentSwarm = params.parentSwarmId ? this.swarms.get(params.parentSwarmId) ?? null : null;
    const parentByConstituentId = new Map(
      (parentSwarm?.constituents ?? []).map((c) => [c.constituentId, c])
    );

    const swarmConstituents: SwarmConstituentState[] = selected.map((c) => {
      const prior = parentByConstituentId.get(c.id);
      const cAddr = buildCanonicalAddressFromContext({
        gate: c.gates[0] ?? 1,
        dimension: 'Being',
        seedText: `${c.id}|${c.ontologicalAddress}`,
      });
      return {
        constituentId: c.id,
        name: c.name,
        kind: c.kind,
        canonicalCode: formatCanonicalAddress(cAddr),
        contactCode: formatContactAddress(cAddr),
        bantuConcord: c.rootConcord,
        bantuExtensions: [...c.extensions],
        lineageFormationIds: prior
          ? [...new Set([...prior.lineageFormationIds, swarmId])]
          : [swarmId],
        acquiredProperties: prior
          ? structuredClone(prior.acquiredProperties)
          : structuredClone(c.acquiredProperties),
        active: true,
      };
    });

    const now = new Date().toISOString();
    const formation: Omit<MobileSwarmFormation, 'inMemoryLoaded'> = {
      id: swarmId,
      name: params.name.trim() || `Swarm ${swarmId}`,
      purpose: params.purpose.trim(),
      occasion: params.occasion.trim(),
      subjectId: subject.id,
      subjectName: subject.displayName,
      ownerAgentId: params.actorAgentId,
      createdAt: now,
      updatedAt: now,
      lifecycle: 'active',
      canonicalAddress,
      canonicalCode,
      contactCode,
      establishedFactories: [...ESTABLISHED_FACTORIES],
      parentSwarmId: parentSwarm?.id ?? null,
      currentSystemId: null,
      constituents: swarmConstituents,
      visitHistory: [],
      latestCheckpoint: null,
      kleinReceiptsCount: 0,
    };

    const kleinToolState = createKleinToolState([
      { id: 'tool-factory', capabilities: ['mesh.invoke'] },
      { id: 'neural-net-maker', capabilities: ['neural.build'] },
      { id: 'model-maker', capabilities: ['model.train'] },
      { id: 'foundry', capabilities: ['foundry.build'] },
    ]);

    this.swarms.set(swarmId, formation);
    this.activeSwarmRuntimes.set(swarmId, { kleinToolState, receipts: [] });
    await this.captureSwarmCheckpoint(swarmId, 'initial-formation');
    await this.persistRegistry();
    return { ...this.swarms.get(swarmId)!, inMemoryLoaded: true };
  }

  public async visitSystem(params: {
    swarmId: string;
    targetSystemId: string;
    actorAgentId: string;
    actorSubjectId?: string | null;
    intent: string;
    factorySteps?: Array<{ id: string; op: 'mesh.invoke' | 'neural.build' | 'model.train' | 'foundry.build'; input?: Record<string, unknown> }>;
    contribution?: { key: string; value: Record<string, unknown> };
    autoWake?: boolean;
  }): Promise<{
    swarm: MobileSwarmFormation;
    targetSystem: FederatedSystemRecord;
    visit: SwarmVisitRecord;
    kleinReceipt: Record<string, unknown>;
  }> {
    await this.ensureLoaded();
    const sId = assertSafeId(params.swarmId, 'swarmId');
    const tId = assertSafeId(params.targetSystemId, 'targetSystemId');
    const swarm = this.swarms.get(sId);
    if (!swarm) throw new NotFoundError(`Swarm "${sId}" not found`);
    if (swarm.ownerAgentId !== params.actorAgentId) {
      throw new ForbiddenError(`Only owner "${swarm.ownerAgentId}" can dispatch swarm "${sId}"`);
    }
    const targetSys = this.systems.get(tId);
    if (!targetSys) throw new NotFoundError(`Target system "${tId}" not found`);

    // Reconstruct swarm if currently offloaded
    if (!this.activeSwarmRuntimes.has(sId)) {
      await this.reconstructSwarm(sId, params.actorAgentId);
    }

    // Enforce destination system's federated permission boundary!
    const visitSubject = params.actorSubjectId ?? swarm.subjectId;
    if (!this.isAuthorized(targetSys.permissions, params.actorAgentId, visitSubject, 'swarm-visit')) {
      throw new ForbiddenError(
        `Swarm "${swarm.name}" (actor "${params.actorAgentId}") is denied permission to visit system "${targetSys.name}"`
      );
    }
    if (
      params.contribution &&
      !this.isAuthorized(targetSys.permissions, params.actorAgentId, visitSubject, 'contribute')
    ) {
      throw new ForbiddenError(
        `Swarm "${swarm.name}" (actor "${params.actorAgentId}") is denied contribution permission on "${targetSys.name}"`
      );
    }

    let wokeDormantSystem = false;
    if (!this.activeRuntimes.has(tId)) {
      if (params.autoWake === false) {
        throw new Error(`Target system "${tId}" is dormant and autoWake is disabled`);
      }
      if (!this.isAuthorized(targetSys.permissions, params.actorAgentId, visitSubject, 'wake')) {
        throw new ForbiddenError(`Swarm "${swarm.name}" is not authorized to wake dormant system "${tId}"`);
      }
      await this.reconstructSystem({
        systemId: tId,
        actorAgentId: params.actorAgentId,
        actorSubjectId: visitSubject,
      });
      wokeDormantSystem = true;
    }

    const swarmRuntime = this.activeSwarmRuntimes.get(sId)!;
    const targetRuntime = this.activeRuntimes.get(tId)!;
    const targetKleinTools = this.getOrCreateKleinToolState(tId);

    // Execute through genuine upstream KleinNeuralSymbolicBridge wired to the 4 established factories!
    const bridge = createKleinNeuralSymbolicBridge({
      authorize: async () => true, // Permission boundary already verified above
      onToolInvoke: (toolId, input) => executeToolFactoryAdapter(toolId, input, swarmRuntime.kleinToolState),
      neuralNetBuilder: (input) => executeNeuralNetMakerAdapter(input, swarmRuntime.kleinToolState),
      modelMaker: (input) => executeModelMakerAdapter(input, swarmRuntime.kleinToolState),
      foundry: (input) => executeFoundryAdapter(input, swarmRuntime.kleinToolState),
    });

    const steps =
      params.factorySteps && params.factorySteps.length > 0
        ? params.factorySteps
        : [
            {
              id: 'inspect_tool',
              op: 'mesh.invoke' as const,
              input: { toolId: 'tool-factory', input: { text: `${params.intent} ${targetSys.occasion}` } },
            },
            {
              id: 'adapt_model',
              op: 'model.train' as const,
              input: {
                name: `${swarm.id}-${targetSys.id}`,
                features: targetSys.phaseSpace.currentVector.slice(0, 4),
              },
            },
          ];

    const receipt = await bridge.execute({
      intent: params.intent || `Visit ${targetSys.name} for ${swarm.occasion}`,
      address: swarm.canonicalAddress,
      steps,
      context: { targetSystemId: tId, swarmId: sId },
      autonomy: 'permissioned',
    });

    if (!receipt.ok) {
      const firstErr = receipt.execution.find((e) => !e.ok)?.error || 'Klein execution failed';
      throw new Error(`Swarm Klein execution rejected: ${firstErr}`);
    }

    swarmRuntime.receipts.push(receipt as unknown as Record<string, unknown>);
    swarm.kleinReceiptsCount = swarmRuntime.receipts.length;

    // Acquire ONLY authorized non-private properties from target system (NEVER privateState!)
    const now = new Date().toISOString();
    const acquiredKeys: string[] = [];
    const propKey = `visited:${targetSys.id}:${targetSys.occasion.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const propValue = `contact=${targetSys.contactCode};emergentP=${JSON.stringify(targetSys.phaseSpace.structuralDynamics.emergentP ?? [])}`;
    for (const sc of swarm.constituents) {
      const alreadyHas = sc.acquiredProperties.some((p) => p.key === propKey && p.value === propValue);
      if (!alreadyHas) {
        sc.acquiredProperties.push({
          key: propKey,
          value: propValue,
          fromConstituentId: targetSys.id,
          fromAddress: targetSys.contactCode,
          viaOperation: 'agreement',
          viaPosition: `G${targetSys.canonicalAddress.gate}/${sc.bantuConcord}`,
          hopDepth: swarm.visitHistory.length + 1,
          acquiredAt: now,
        });
      }
    }
    acquiredKeys.push(propKey);

    // Deliver contribution to target system's public applicationState
    let contributedKey: string | null = null;
    if (params.contribution) {
      contributedKey = params.contribution.key;
      const contributionsMap =
        (targetRuntime.applicationState.swarmContributions as Record<string, unknown>) ?? {};
      contributionsMap[contributedKey] = {
        fromSwarmId: swarm.id,
        fromSwarmName: swarm.name,
        fromSwarmContactCode: swarm.contactCode,
        kleinEvaluationId: receipt.kleinEvaluationId,
        contributedAt: now,
        payload: params.contribution.value,
      };
      targetRuntime.applicationState.swarmContributions = contributionsMap;
      targetRuntime.estimatedMemoryBytes = estimateBytes(targetRuntime);
    }

    targetKleinTools.record(
      'tool-factory',
      { operation: 'swarm-visit', swarmId: swarm.id, intent: params.intent },
      { output: { kleinEvaluationId: receipt.kleinEvaluationId, contributedKey }, accepted: true }
    );
    targetRuntime.kleinToolSnapshot = targetKleinTools.snapshot();

    const fromSystemId = swarm.currentSystemId;
    swarm.currentSystemId = tId;
    swarm.updatedAt = now;

    const visit: SwarmVisitRecord = {
      id: `visit-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: now,
      fromSystemId,
      targetSystemId: tId,
      targetSystemName: targetSys.name,
      actorAgentId: params.actorAgentId,
      intent: params.intent,
      wokeDormantSystem,
      factoryOpsExecuted: steps.map((s) => s.op),
      kleinEvaluationId: receipt.kleinEvaluationId,
      acquiredPropertyKeys: acquiredKeys,
      contributedArtifactKey: contributedKey,
      authorized: true,
      summary: `Swarm "${swarm.name}" moved ${fromSystemId ?? 'mesh'} -> "${targetSys.name}", executed [${steps.map((s) => s.op).join(', ')}], acquired [${acquiredKeys.join(', ')}]${contributedKey ? `, contributed "${contributedKey}"` : ''}.`,
    };
    swarm.visitHistory.push(visit);

    targetSys.updatedAt = now;
    targetSys.history.push({
      id: `hist-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: now,
      operation: contributedKey ? 'swarm-contribute' : 'swarm-visit',
      actorAgentId: params.actorAgentId,
      swarmId: swarm.id,
      summary: visit.summary,
    });

    await this.captureSwarmCheckpoint(sId, `post-visit-${tId}`);
    await this.persistRegistry();

    return {
      swarm: { ...swarm, inMemoryLoaded: true },
      targetSystem: this.sanitizeSystemForCaller(targetSys, params.actorAgentId, visitSubject),
      visit,
      kleinReceipt: receipt as unknown as Record<string, unknown>,
    };
  }

  public async recomposeSwarm(params: {
    sourceSwarmId: string;
    name: string;
    purpose: string;
    occasion: string;
    subjectId?: string;
    actorAgentId: string;
    addConstituentIds?: string[];
    removeConstituentIds?: string[];
  }): Promise<MobileSwarmFormation> {
    await this.ensureLoaded();
    const srcId = assertSafeId(params.sourceSwarmId, 'sourceSwarmId');
    const source = this.swarms.get(srcId);
    if (!source) throw new NotFoundError(`Source swarm "${srcId}" not found`);
    if (source.ownerAgentId !== params.actorAgentId) {
      throw new ForbiddenError(`Only owner "${source.ownerAgentId}" can recompose swarm "${srcId}"`);
    }

    const removeSet = new Set(params.removeConstituentIds ?? []);
    const keptIds = source.constituents
      .map((c) => c.constituentId)
      .filter((cid) => !removeSet.has(cid));
    const combinedIds = [...new Set([...keptIds, ...(params.addConstituentIds ?? [])])];

    return this.formSwarm({
      name: params.name,
      purpose: params.purpose,
      occasion: params.occasion,
      subjectId: params.subjectId ?? source.subjectId,
      actorAgentId: params.actorAgentId,
      constituentIds: combinedIds,
      parentSwarmId: source.id,
    });
  }

  private async captureSwarmCheckpoint(swarmId: string, label: string): Promise<SystemCheckpointSummary> {
    const id = assertSafeId(swarmId, 'swarmId');
    const swarm = this.swarms.get(id);
    if (!swarm) throw new NotFoundError(`Swarm "${id}" not found`);
    const rt = this.activeSwarmRuntimes.get(id);
    const versionId = `swchk-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const createdAt = new Date().toISOString();

    const payload: SwarmCheckpointPayload = {
      schema: 'automind.swarm-state-payload.v1',
      swarmId: id,
      name: swarm.name,
      purpose: swarm.purpose,
      occasion: swarm.occasion,
      subjectId: swarm.subjectId,
      canonicalAddress: swarm.canonicalAddress,
      currentSystemId: swarm.currentSystemId,
      constituents: structuredClone(swarm.constituents),
      visitHistory: structuredClone(swarm.visitHistory),
      kleinReceipts: structuredClone(rt?.receipts ?? []),
    };

    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const mm = new ExactMorphMirStore();
    const manifest = mm.storeBytes(`${id}-${versionId}.json`, bytes, 16384);
    const filePath = confinePath(this.swarmCheckpointsDir, id, `${versionId}.json`);
    const envelope: MorphMirCheckpointEnvelope = {
      schema: 'automind.morphmir-checkpoint.v1',
      systemId: id,
      versionId,
      label,
      createdAt,
      manifestAddress: manifest.address,
      stateSha256: manifest.sha256,
      chunkStore: mm.exportSnapshot(),
    };
    await atomicWriteJson(filePath, envelope);

    const summary: SystemCheckpointSummary = {
      versionId,
      createdAt,
      label,
      manifestAddress: manifest.address,
      stateSha256: manifest.sha256,
      chunkCount: manifest.chunkCount,
      byteLength: manifest.byteLength,
      phaseTick: swarm.visitHistory.length,
      unfinishedCount: 0,
      constituentCount: swarm.constituents.length,
      filePath,
    };
    swarm.latestCheckpoint = summary;
    return summary;
  }

  public async suspendSwarm(swarmId: string, actorAgentId: string): Promise<MobileSwarmFormation> {
    await this.ensureLoaded();
    const id = assertSafeId(swarmId, 'swarmId');
    const swarm = this.swarms.get(id);
    if (!swarm) throw new NotFoundError(`Swarm "${id}" not found`);
    if (swarm.ownerAgentId !== actorAgentId) {
      throw new ForbiddenError(`Only owner "${swarm.ownerAgentId}" can suspend swarm "${id}"`);
    }
    if (this.activeSwarmRuntimes.has(id)) {
      await this.captureSwarmCheckpoint(id, 'suspend-offload');
      this.activeSwarmRuntimes.delete(id);
    }
    swarm.lifecycle = 'suspended-offloaded';
    swarm.updatedAt = new Date().toISOString();
    await this.persistRegistry();
    return { ...swarm, inMemoryLoaded: false };
  }

  public async reconstructSwarm(swarmId: string, actorAgentId: string): Promise<MobileSwarmFormation> {
    await this.ensureLoaded();
    const id = assertSafeId(swarmId, 'swarmId');
    const swarm = this.swarms.get(id);
    if (!swarm) throw new NotFoundError(`Swarm "${id}" not found`);
    if (swarm.ownerAgentId !== actorAgentId) {
      throw new ForbiddenError(`Only owner "${swarm.ownerAgentId}" can reconstruct swarm "${id}"`);
    }
    if (!swarm.latestCheckpoint) {
      throw new Error(`Swarm "${id}" has no checkpoint to reconstruct`);
    }
    const checkpointPath = confinePath(
      this.swarmCheckpointsDir,
      id,
      `${assertSafeId(swarm.latestCheckpoint.versionId, 'versionId')}.json`
    );
    const envelope = JSON.parse(await fs.readFile(checkpointPath, 'utf8')) as MorphMirCheckpointEnvelope;
    const store = ExactMorphMirStore.importSnapshot(envelope.chunkStore);
    const rebuilt = store.rebuild(envelope.manifestAddress);
    if (rebuilt.sha256 !== envelope.stateSha256) {
      throw new Error(`Swarm MorphMir integrity check failed for ${id}`);
    }
    const decoded = JSON.parse(new TextDecoder().decode(rebuilt.bytes)) as SwarmCheckpointPayload;
    swarm.constituents = structuredClone(decoded.constituents);
    swarm.visitHistory = structuredClone(decoded.visitHistory);
    swarm.currentSystemId = decoded.currentSystemId;
    swarm.lifecycle = 'active';
    swarm.updatedAt = new Date().toISOString();

    const kleinToolState = createKleinToolState([
      { id: 'tool-factory', capabilities: ['mesh.invoke'] },
      { id: 'neural-net-maker', capabilities: ['neural.build'] },
      { id: 'model-maker', capabilities: ['model.train'] },
      { id: 'foundry', capabilities: ['foundry.build'] },
    ]);
    this.activeSwarmRuntimes.set(id, {
      kleinToolState,
      receipts: structuredClone(decoded.kleinReceipts),
    });
    swarm.kleinReceiptsCount = decoded.kleinReceipts.length;
    await this.persistRegistry();
    return { ...swarm, inMemoryLoaded: true };
  }
}

export const generativeSystemsEngine = new GenerativeSystemsEngine();
