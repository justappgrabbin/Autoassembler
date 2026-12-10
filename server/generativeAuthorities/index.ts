import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CanonicalArcAxisName,
  CanonicalDimensionName,
  CanonicalGenerativeAddress,
  ColorDomainKind,
  DimensionalMappingReconciliation,
  EstablishedFactoryAuthority,
  SubstructureInspectionReport,
} from '../../src/types/automind.ts';

// Direct imports from the verbatim vendored upstream authority files
// (https://github.com/justappgrabbin/Generative-address-system @ ce1704d5d53d5729b499463f7eeaf5dcd5091550)
import * as canonicalAddressMod from './upstream/authorities/execution-spine/src/canonical-address.mjs';
import * as canonicalCodeMod from './upstream/authorities/execution-spine/src/pure-synthia/integration/canonical-address-code.js';
import * as phaseSpaceMod from './upstream/authorities/execution-spine/src/pure-synthia/engine/v2/phase_space_engine.js';
import * as strictAddressMod from './upstream/extensions/generative-address-morphology/src/core/strict-address.mjs';
import * as structuralSpaceMod from './upstream/extensions/generative-address-morphology/src/core/structural-space.mjs';
import * as structuralDynamicsMod from './upstream/extensions/generative-address-morphology/src/core/structural-dynamics.mjs';
import * as morphMirMod from './upstream/extensions/morphmir-memory/src/index.mjs';
import * as kleinToolStateMod from './upstream/src/klein-tool-state.mjs';
import * as kleinBridgeMod from './upstream/extensions/klein-neural-symbolic/src/klein-neural-symbolic.mjs';
import * as constantsMod from './upstream/authorities/execution-spine/src/pure-synthia/state-space/constants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ESTABLISHED_FACTORIES: readonly EstablishedFactoryAuthority[] = Object.freeze([
  'tool-factory',
  'neural-net-maker',
  'model-maker',
  'foundry',
]);

export const CANONICAL_DIMENSIONS: readonly CanonicalDimensionName[] =
  canonicalAddressMod.DIMENSIONS as readonly CanonicalDimensionName[];

export const CANONICAL_AXES: readonly CanonicalArcAxisName[] =
  canonicalAddressMod.AXES as readonly CanonicalArcAxisName[];

/**
 * Explicit transparent reconciliation of the dimensional W-question mapping.
 * Primary text authority: Ra Uru Hu, COLORS (The Biversity 2001 / Human Design America 2002, p. 40)
 * and The Human Design System (1991/1992 Black Book, JUT pp. 112-120), which agrees verbatim with
 * upstream state-space/constants.js:
 *   Base 1 Movement -> Where? | Base 2 Evolution -> What? | Base 3 Being -> When?
 *   Base 4 Design -> Why?     | Base 5 Space -> Who? (emergent/subjective)
 * Upstream donor phase_space_engine.js is preserved verbatim alongside this authoritative table.
 */
export const DIMENSIONAL_MAPPING_RECONCILIATION: DimensionalMappingReconciliation = Object.freeze({
  authoritativeInterrogative: Object.freeze({
    Who: 'Space',
    Where: 'Movement',
    What: 'Evolution',
    When: 'Being',
    Why: 'Design',
  }),
  donorPhaseSpaceInterrogative: Object.freeze({
    Who: 'Space',
    What: 'Movement',
    Where: 'Being',
    When: 'Evolution',
    Why: 'Design',
  }),
  donorConstantsInterrogative: Object.freeze({
    Who: 'Space',
    Where: 'Movement',
    What: 'Evolution',
    When: 'Being',
    Why: 'Design',
  }),
  discrepancyNote:
    'Primary authority Ra Uru Hu COLORS (2001/2002) p. 40 and upstream state-space/constants.js agree on Base 1-5: Where->Movement, What->Evolution, When->Being, Why->Design, Who->Space (emergent subjective position). Upstream donor phase_space_engine.js uses What->Movement, When->Evolution, Where->Being and is preserved verbatim so both projections remain inspectable with explicit provenance.',
});

export interface UpstreamProvenanceManifest {
  sourceRepository: string;
  sourceCommit: string;
  vendoredAt: string;
  fileCount: number;
  files: Array<{ remotePath: string; sha256: string; bytes: number }>;
}

let cachedProvenance: UpstreamProvenanceManifest | null = null;

export function getAuthorityProvenance(): UpstreamProvenanceManifest {
  if (cachedProvenance) return cachedProvenance;
  const manifestPath = path.join(__dirname, 'PROVENANCE.json');
  const parsed = JSON.parse(fsSync.readFileSync(manifestPath, 'utf8')) as UpstreamProvenanceManifest;
  cachedProvenance = parsed;
  return parsed;
}

export function validateCanonicalAddress(address: CanonicalGenerativeAddress): boolean {
  return Boolean(canonicalAddressMod.validateCanonicalAddress(address));
}

export function canonicalAddressKey(address: CanonicalGenerativeAddress): string {
  return String(canonicalAddressMod.canonicalAddressKey(address));
}

/**
 * Encodes the full 13-field canonical address code.
 * Normalizes structured degree/arcAxis into deterministic compact codes while
 * preserving the upstream canonical-address-code.js field order & privacy boundary.
 */
export function formatCanonicalAddress(address: CanonicalGenerativeAddress): string {
  const dimIndex = Math.max(1, CANONICAL_DIMENSIONS.indexOf(address.dimension) + 1);
  const degreeStr =
    typeof address.degree === 'object' && address.degree !== null
      ? `${address.degree.band}-${address.degree.subdivision}`
      : String(address.degree);
  const arcStr = `${address.arcAxis.arcUnit}-${address.arcAxis.axis[0]}`;
  return String(
    canonicalCodeMod.formatCanonicalAddress({
      ...address,
      dimension: dimIndex,
      degree: degreeStr,
      arcAxis: arcStr,
    })
  );
}

/**
 * Privacy/contact boundary enforced directly by upstream canonical-address-code.js:
 * never exposes below Base (D/M/S/A/Z/H stay private/internal).
 */
export function formatContactAddress(address: CanonicalGenerativeAddress): string {
  const dimIndex = Math.max(1, CANONICAL_DIMENSIONS.indexOf(address.dimension) + 1);
  return String(
    canonicalCodeMod.formatContactAddress({
      ...address,
      dimension: dimIndex,
    })
  );
}

export function validateStrictAddress(
  address: CanonicalGenerativeAddress,
  options?: { requireComplete?: boolean }
): { complete: boolean; coordinates: Record<string, unknown>; provenance: Record<string, unknown> } {
  const degreeNum =
    typeof address.degree === 'object' && address.degree !== null
      ? address.degree.band * 29 + address.degree.subdivision
      : address.degree;
  return strictAddressMod.validateStrictAddress(
    { ...address, degree: degreeNum },
    options
  ) as { complete: boolean; coordinates: Record<string, unknown>; provenance: Record<string, unknown> };
}

export function createFractalAddressSpace(depth = 1): {
  depth: number;
  statesPerLayer: number;
  totalStates: string;
} {
  const space = new structuralSpaceMod.FractalAddressSpace({ depth });
  const snap = space.snapshot() as Record<string, unknown>;
  const statesPerLayer = Number(snap.layerCardinality ?? snap.statesPerLayer ?? 69120);
  const rawTotal = snap.totalCardinality ?? snap.totalStates ?? BigInt(statesPerLayer) ** BigInt(depth);
  return {
    depth,
    statesPerLayer,
    totalStates: String(rawTotal),
  };
}

export function runStructuralAnalysis(
  text: string,
  context: Record<string, unknown> = {}
): Record<string, unknown> {
  return structuralSpaceMod.analyzeStructure(text, context) as Record<string, unknown>;
}

export function advanceStructuralDynamics(params: {
  vectors: { M: number[]; E: number[]; B: number[]; I: number[] };
  tensor: number[][];
  activeFields?: Array<'M' | 'E' | 'B' | 'I'>;
  openEdges?: string[];
  readout?: { MI?: number; EB?: number } | null;
}): {
  vectors: { M: number[] | null; E: number[] | null; B: number[] | null; I: number[] | null };
  P: { role: 'emergent'; value: number[] | null; status: string; formula: string | null };
  trace: Record<string, unknown>;
} {
  return (structuralDynamicsMod.advanceStructuralState as (input: unknown) => unknown)(
    params
  ) as {
    vectors: { M: number[] | null; E: number[] | null; B: number[] | null; I: number[] | null };
    P: { role: 'emergent'; value: number[] | null; status: string; formula: string | null };
    trace: Record<string, unknown>;
  };
}

export const JUT_TOPOLOGY = structuralSpaceMod.JUT_TOPOLOGY as {
  nodes: Array<{ id: string; label: string }>;
  relations: Array<{ id: string; from: string; to: string; label: string }>;
};

export interface PhaseComposeResult {
  finalState: {
    vector: number[];
    address: string;
    form?: string;
    portals?: Array<{ id: string; target: string; distance: number; direction: number }>;
  };
  trace: Array<{
    stage: CanonicalDimensionName;
    input: unknown;
    output: unknown;
    events: unknown[];
    operator: string;
  }>;
  errors: unknown[];
  complete: boolean;
  tick: number;
  reconciledProjection: Record<string, { stage: CanonicalDimensionName; eventsCount: number }>;
  donorProjection: Record<string, { stage: CanonicalDimensionName; eventsCount: number }>;
}

export class ReconciledPhaseSpaceRuntime {
  private readonly engine: InstanceType<typeof phaseSpaceMod.PhaseSpaceEngine>;
  public readonly seed: number;
  private _tick: number;

  constructor(seed: number, initialTick = 0) {
    this.seed = seed >>> 0;
    this._tick = Math.max(0, Math.floor(initialTick));
    this.engine = new phaseSpaceMod.PhaseSpaceEngine({ seed: this.seed });
    if (this._tick > 0) {
      this.engine.tick = this._tick;
    }
  }

  get tick(): number {
    return Math.max(this._tick, Number(this.engine.tick || 0));
  }

  compose(initialState: { vector: number[]; [key: string]: unknown }, context: Record<string, unknown> = {}): PhaseComposeResult {
    const out = this.engine.compose(initialState, context) as {
      finalState: PhaseComposeResult['finalState'];
      trace: PhaseComposeResult['trace'];
      errors: unknown[];
      complete: boolean;
    };
    this._tick = Math.max(this._tick + 1, Number(this.engine.tick || 0));
    this.engine.tick = this._tick;
    const donorRaw = this.engine.project(out.trace, 'interrogative') as Record<
      string,
      { stage: CanonicalDimensionName; events?: unknown[] }
    >;
    const donorProjection: Record<string, { stage: CanonicalDimensionName; eventsCount: number }> = {};
    for (const [k, v] of Object.entries(donorRaw)) {
      donorProjection[k] = {
        stage: v.stage,
        eventsCount: Array.isArray(v.events) ? v.events.length : 0,
      };
    }

    const reconciledProjection: Record<string, { stage: CanonicalDimensionName; eventsCount: number }> = {};
    for (const [question, stageName] of Object.entries(
      DIMENSIONAL_MAPPING_RECONCILIATION.authoritativeInterrogative
    )) {
      const stage = out.trace.find((t) => t.stage === stageName);
      if (stage) {
        reconciledProjection[question] = {
          stage: stage.stage,
          eventsCount: Array.isArray(stage.events) ? stage.events.length : 0,
        };
      }
    }

    return {
      ...out,
      tick: this.tick,
      reconciledProjection,
      donorProjection,
    };
  }
}

export interface ExactChunkManifest {
  address: string;
  name: string;
  byteLength: number;
  sha256: string;
  chunkSize: number;
  chunkCount: number;
  chunks: readonly string[];
  supersedes: string | null;
}

export interface ExactChunkMemoryExport {
  schema: string;
  manifests: ExactChunkManifest[];
  records: Array<{
    address: string;
    index: number;
    start: number;
    byteLength: number;
    sha256: string;
    supersedes: string | null;
    bytes: string; // base64
  }>;
  latestByName: Array<[string, string]>;
}

export class ExactMorphMirStore {
  private readonly store: InstanceType<typeof morphMirMod.ExactChunkMemory>;

  constructor(existing?: InstanceType<typeof morphMirMod.ExactChunkMemory>) {
    this.store = existing ?? new morphMirMod.ExactChunkMemory();
  }

  storeBytes(name: string, bytes: Uint8Array, chunkSize = 16384): ExactChunkManifest {
    return this.store.store(name, bytes, { chunkSize }) as ExactChunkManifest;
  }

  rebuild(manifestAddress: string): { bytes: Uint8Array; sha256: string; manifest: ExactChunkManifest } {
    return this.store.rebuild(manifestAddress) as {
      bytes: Uint8Array;
      sha256: string;
      manifest: ExactChunkManifest;
    };
  }

  exportSnapshot(): ExactChunkMemoryExport {
    return this.store.export() as ExactChunkMemoryExport;
  }

  static importSnapshot(snapshot: ExactChunkMemoryExport): ExactMorphMirStore {
    const raw = morphMirMod.ExactChunkMemory.import(snapshot);
    return new ExactMorphMirStore(raw);
  }
}

export function createKleinToolState(
  catalog: Array<{ id: string; capabilities: string[] }>
): {
  record: (toolId: string, input: Record<string, unknown>, result: Record<string, unknown>, context?: Record<string, unknown>) => Record<string, unknown>;
  snapshot: () => Record<string, unknown>;
} {
  return new kleinToolStateMod.KleinToolState(catalog);
}

export interface KleinWitnessBridgeOptions {
  authorize: (req: {
    op: string;
    id: string;
    input: unknown;
    address: CanonicalGenerativeAddress;
    autonomy: string;
    witness: { evaluationId: string };
  }) => Promise<boolean> | boolean;
  onToolInvoke: (
    toolId: string,
    input: Record<string, unknown>,
    meta: { address: CanonicalGenerativeAddress; source: string }
  ) => unknown;
  neuralNetBuilder: (input: Record<string, unknown>, ctx: Record<string, unknown>) => Promise<unknown> | unknown;
  modelMaker: (input: Record<string, unknown>, ctx: Record<string, unknown>) => Promise<unknown> | unknown;
  foundry: (input: Record<string, unknown>, ctx: Record<string, unknown>) => Promise<unknown> | unknown;
}

export function createKleinNeuralSymbolicBridge(options: KleinWitnessBridgeOptions): {
  register: (name: string, execute: (input: unknown, ctx: Record<string, unknown>) => unknown, opts?: { sideEffect?: boolean }) => void;
  execute: (params: {
    intent: string;
    address: CanonicalGenerativeAddress;
    steps: Array<{ id: string; op: string; input?: unknown }>;
    context?: Record<string, unknown>;
    autonomy?: 'manual' | 'permissioned';
  }) => Promise<{
    ok: boolean;
    address: CanonicalGenerativeAddress;
    intent: string;
    kleinEvaluationId: string;
    execution: Array<{ id: string; op: string; ok: boolean; error?: string }>;
    output?: unknown;
  }>;
  receipts: Array<Record<string, unknown>>;
  capabilities: Map<string, unknown>;
} {
  let evalSeq = 0;
  const assembly = {
    klein: {
      evaluate: (request: {
        nodeId: string;
        eventType: string;
        address: CanonicalGenerativeAddress;
        dimension: CanonicalDimensionName;
        context?: Record<string, unknown>;
        invocations?: Array<{ toolId: string; input: Record<string, unknown> }>;
      }) => {
        evalSeq += 1;
        const perInvocation = (request.invocations ?? []).map((inv) => {
          const text = String(inv.input?.text ?? '');
          return {
            toolId: inv.toolId,
            accepted: text.trim().length > 0,
            error: null,
          };
        });
        return {
          evaluationId: `klein-eval-${evalSeq}-${Date.now().toString(36)}`,
          perInvocation,
          result: { direction: perInvocation.every((x) => x.accepted) ? 'toward' : 'away' },
        };
      },
    },
    invoke: (toolId: string, input: Record<string, unknown>, meta: { address: CanonicalGenerativeAddress; source: string }) => {
      return options.onToolInvoke(toolId, input, meta);
    },
  };

  const BridgeCtor = kleinBridgeMod.KleinNeuralSymbolicBridge as unknown as new (
    cfg: Record<string, unknown>
  ) => {
    register: (name: string, execute: (input: unknown, ctx: Record<string, unknown>) => unknown, opts?: { sideEffect?: boolean }) => void;
    execute: (params: {
      intent: string;
      address: CanonicalGenerativeAddress;
      steps: Array<{ id: string; op: string; input?: unknown }>;
      context?: Record<string, unknown>;
      autonomy?: 'manual' | 'permissioned';
    }) => Promise<{
      ok: boolean;
      address: CanonicalGenerativeAddress;
      intent: string;
      kleinEvaluationId: string;
      execution: Array<{ id: string; op: string; ok: boolean; error?: string }>;
      output?: unknown;
    }>;
    receipts: Array<Record<string, unknown>>;
    capabilities: Map<string, unknown>;
  };

  return new BridgeCtor({
    assembly,
    validateCanonicalAddress: (addr: CanonicalGenerativeAddress) => validateCanonicalAddress(addr),
    authorize: options.authorize,
    neuralNetBuilder: options.neuralNetBuilder,
    modelMaker: options.modelMaker,
    foundry: options.foundry,
  });
}

export const STATE_SPACE_CONSTANTS = Object.freeze({
  WHEEL_ARCSECONDS: Number(constantsMod.WHEEL_ARCSECONDS),
  GATE_ARCSECONDS: Number(constantsMod.GATE_ARCSECONDS),
  LINE_ARCSECONDS: Number(constantsMod.LINE_ARCSECONDS),
  COLOR_ARCSECONDS: Number(constantsMod.COLOR_ARCSECONDS),
  TONE_ARCSECONDS: Number(constantsMod.TONE_ARCSECONDS),
  BASE_ARCSECONDS: Number(constantsMod.BASE_ARCSECONDS),
  SCALES: [...(constantsMod.SCALES as string[])],
});

// ---------------------------------------------------------------------------
// Primary-Text Human Design Substructure Tables (Ra Uru Hu COLORS p. 7, 21, 40
// & Color in Human Design Research Report)
// Strictly separates Gate > Line > Color (domain-scoped) > Tone > Base.
// ---------------------------------------------------------------------------

export const BASE_TABLE = Object.freeze({
  1: {
    index: 1,
    dimension: 'Movement' as CanonicalDimensionName,
    aspect: 'Individuality',
    polarity: 'Yang/Yang',
    mode: 'Reactive',
    interrogative: 'Where?' as const,
    sense: 'Seeing',
    keynote: 'Location',
    statement: 'Uniqueness: "I Define"',
    theme: 'to measure, to name',
  },
  2: {
    index: 2,
    dimension: 'Evolution' as CanonicalDimensionName,
    aspect: 'Mind',
    polarity: 'Yang/Yin',
    mode: 'Integrative',
    interrogative: 'What?' as const,
    sense: 'Taste',
    keynote: 'Identification',
    statement: 'Role: "I Remember"',
    theme: 'transgenerational consciousness',
  },
  3: {
    index: 3,
    dimension: 'Being' as CanonicalDimensionName,
    aspect: 'Body',
    polarity: 'Yin/Yin',
    mode: 'Objective',
    interrogative: 'When?' as const,
    sense: 'Touching',
    keynote: 'Collaboration',
    statement: 'Genetics: "I Am"',
    theme: 'Matter is Being',
  },
  4: {
    index: 4,
    dimension: 'Design' as CanonicalDimensionName,
    aspect: 'Ego',
    polarity: 'Yin/Yang',
    mode: 'Progressive',
    interrogative: 'Why?' as const,
    sense: 'Smell',
    keynote: 'Manifestation',
    statement: 'Self: "I Design"',
    theme: 'information feed',
  },
  5: {
    index: 5,
    dimension: 'Space' as CanonicalDimensionName,
    aspect: 'Personality',
    polarity: 'SPACE/ILLUSION',
    mode: 'Subjective',
    interrogative: 'Who?' as const,
    sense: 'Hearing',
    keynote: 'Mutation',
    statement: 'Presence: "I Think"',
    theme: 'Communication',
  },
});

export const COLOR_DOMAIN_TABLES: Record<
  ColorDomainKind,
  Record<number, { keynote: string; binaryModes: [string, string] }>
> = Object.freeze({
  motivation: {
    1: { keynote: 'Fear', binaryModes: ['Communalist', 'Separatist'] },
    2: { keynote: 'Hope', binaryModes: ['Theist', 'Anti-theist'] },
    3: { keynote: 'Desire', binaryModes: ['Leader', 'Follower'] },
    4: { keynote: 'Need', binaryModes: ['Master', 'Novice'] },
    5: { keynote: 'Guilt', binaryModes: ['Conditioner', 'Conditioned'] },
    6: { keynote: 'Innocence', binaryModes: ['Observer', 'Observed'] },
  },
  determination: {
    1: { keynote: 'Appetite', binaryModes: ['Consecutive', 'Alternating'] },
    2: { keynote: 'Taste', binaryModes: ['Open', 'Closed'] },
    3: { keynote: 'Thirst', binaryModes: ['Hot', 'Cold'] },
    4: { keynote: 'Touch', binaryModes: ['Calm', 'Nervous'] },
    5: { keynote: 'Sound', binaryModes: ['High', 'Low'] },
    6: { keynote: 'Light', binaryModes: ['Direct', 'Indirect'] },
  },
  environment: {
    1: { keynote: 'Caves', binaryModes: ['Selective', 'Blending'] },
    2: { keynote: 'Markets', binaryModes: ['Internal', 'External'] },
    3: { keynote: 'Kitchens', binaryModes: ['Wet', 'Dry'] },
    4: { keynote: 'Mountains', binaryModes: ['Active', 'Passive'] },
    5: { keynote: 'Valleys', binaryModes: ['Narrow', 'Wide'] },
    6: { keynote: 'Shores', binaryModes: ['Natural', 'Artificial'] },
  },
  view: {
    1: { keynote: 'Survival', binaryModes: ['Communalist', 'Separatist'] },
    2: { keynote: 'Possibility', binaryModes: ['Theist', 'Anti-theist'] },
    3: { keynote: 'Power', binaryModes: ['Leader', 'Follower'] },
    4: { keynote: 'Wanting', binaryModes: ['Master', 'Novice'] },
    5: { keynote: 'Probability', binaryModes: ['Conditioner', 'Conditioned'] },
    6: { keynote: 'Personal', binaryModes: ['Observer', 'Observed'] },
  },
});

export const TONE_TABLE: Record<
  number,
  { theme: string; departmentSense: string; centerBinary: 'Splenic' | 'Ajna' | 'Solar Plexus' }
> = Object.freeze({
  1: { theme: 'Security', departmentSense: 'Smell', centerBinary: 'Splenic' as const },
  2: { theme: 'Uncertainty', departmentSense: 'Taste', centerBinary: 'Splenic' as const },
  3: { theme: 'Action', departmentSense: 'Outer Vision', centerBinary: 'Ajna' as const },
  4: { theme: 'Meditation', departmentSense: 'Inner Vision', centerBinary: 'Ajna' as const },
  5: { theme: 'Judgment', departmentSense: 'Feeling', centerBinary: 'Solar Plexus' as const },
  6: { theme: 'Acceptance', departmentSense: 'Touch', centerBinary: 'Solar Plexus' as const },
});

/**
 * Exact harmonic / transference involution on 1..6:
 *   T(c) = 1 + ((c + 2) mod 6)  ->  1<->4, 2<->5, 3<->6, with T(T(c)) === c.
 */
export function colorHarmonicPartner(index: number): number {
  if (!Number.isInteger(index) || index < 1 || index > 6) {
    throw new Error(`Substructure index must be an integer 1..6, got ${index}`);
  }
  return 1 + ((index + 2) % 6);
}

/**
 * Explicitly distinguishes Resonance (same index), Harmony/Transference (1<->4, 2<->5, 3<->6),
 * and Dissonance (all other pairs) per Ra Uru Hu COLORS p. 5 & p. 28.
 */
export function evaluateSubstructureRelation(
  a: number,
  b: number
): 'resonance' | 'harmony' | 'dissonance' {
  if (!Number.isInteger(a) || a < 1 || a > 6 || !Number.isInteger(b) || b < 1 || b > 6) {
    throw new Error(`Substructure indices must be integers 1..6, got (${a}, ${b})`);
  }
  if (a === b) return 'resonance';
  if (b === colorHarmonicPartner(a)) return 'harmony';
  return 'dissonance';
}

function centerBinaryForSixfold(index: number): 'Splenic' | 'Ajna' | 'Solar Plexus' {
  if (index <= 2) return 'Splenic';
  if (index <= 4) return 'Ajna';
  return 'Solar Plexus';
}

/**
 * Domain-scoped Color M(c, d) + Tone + Base substructure inspector.
 * Never treats Color as visible RGB hue or domain-free, and never conflates Tone with Color.
 */
export function inspectSubstructure(params: {
  gate: number;
  line: number;
  color: number;
  tone: number;
  base: number;
  domain: ColorDomainKind;
}): SubstructureInspectionReport {
  const { gate, line, color, tone, base, domain } = params;
  if (!Number.isInteger(gate) || gate < 1 || gate > 64) {
    throw new Error(`Gate must be an integer 1..64, got ${gate}`);
  }
  if (!Number.isInteger(line) || line < 1 || line > 6) {
    throw new Error(`Line must be an integer 1..6, got ${line}`);
  }
  if (!Number.isInteger(color) || color < 1 || color > 6) {
    throw new Error(`Color must be an integer 1..6, got ${color}`);
  }
  if (!Number.isInteger(tone) || tone < 1 || tone > 6) {
    throw new Error(`Tone must be an integer 1..6, got ${tone}`);
  }
  if (!Number.isInteger(base) || base < 1 || base > 5) {
    throw new Error(`Base must be an integer 1..5, got ${base}`);
  }
  const domainTable = COLOR_DOMAIN_TABLES[domain];
  if (!domainTable) {
    throw new Error(`Explicit Color domain required: motivation | determination | environment | view`);
  }

  const colorInfo = domainTable[color];
  const partner = colorHarmonicPartner(color);
  const partnerInfo = domainTable[partner];
  const toneInfo = TONE_TABLE[tone];
  const baseInfo = BASE_TABLE[base as 1 | 2 | 3 | 4 | 5];

  return {
    gate,
    line,
    color,
    tone,
    base,
    domain,
    colorEntry: {
      index: color,
      domain,
      keynote: colorInfo.keynote,
      binaryModes: colorInfo.binaryModes,
      centerBinary: centerBinaryForSixfold(color),
      orientation: color <= 3 ? 'Left / Active' : 'Right / Passive',
      harmonicPartner: partner,
      harmonicPartnerKeynote: partnerInfo.keynote,
    },
    toneEntry: {
      index: tone,
      theme: toneInfo.theme,
      departmentSense: toneInfo.departmentSense,
      centerBinary: toneInfo.centerBinary,
      orientation: tone <= 3 ? 'Left / Active' : 'Right / Passive',
      directLinkToLine: false,
      note: 'Tone is the underlying cognitive/chemical sensory variable beneath Color and has no direct link to Line (Ra Uru Hu, COLORS p. 21-22).',
    },
    baseEntry: baseInfo,
    relations: {
      lineToColor: evaluateSubstructureRelation(line, color),
      colorToTone: evaluateSubstructureRelation(color, tone),
      toneToLine: 'none (Color mediates between Tone and Line)',
    },
    geometry: {
      totalSubdivisions: 69120,
      gateArc: `5°37'30"`,
      lineArc: `56'15"`,
      colorArc: `9'22.5"`,
      toneArc: `1'33.75"`,
      baseArc: `18.75"`,
    },
    provenance: {
      primaryText: 'Ra Uru Hu, COLORS (Biversity 2001 / Human Design America 2002, pp. 5, 7, 21-22, 40) & Black Book JUT (1991, pp. 112-120)',
      mathFormula: '64 × 6 × 6 × 6 × 5 = 69,120 subdivisions; T(c) = 1 + ((c + 2) mod 6)',
    },
  };
}

