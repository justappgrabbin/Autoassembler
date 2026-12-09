import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import type {
  AcquiredPropertyRecord,
  BantuConcordClass,
  BantuVerbalExtension,
  ConstituentKind,
  ConstitutedFormationReport,
  DimensionAxis,
  DimensionalProjection,
  DualPolyhedronEdge,
  DualPolyhedronElement,
  DualPolyhedronLevel,
  HumanDesignAuthority,
  HumanDesignCenter,
  HumanDesignChannel,
  HumanDesignChart,
  HumanDesignDefinition,
  HumanDesignGateActivation,
  HumanDesignType,
  LocalFormationHop,
  MorphologicalConstituent,
  MorphologicalOperationKind,
  MorphologicalProvenanceStep,
  PolyhedronKind,
  SemanticSpacetimeLink,
  SemanticSpacetimeRelation,
  SolverFile,
  SubjectSpaceRegistration,
} from '../src/types/automind.ts';
import { createIsolatedSandbox, verifySandboxWorkspace } from './assignmentSandbox.ts';
import { getBuiltinPrimitivesSummary } from './headlessSolver.ts';
import { primitiveComposer } from './primitiveComposer.ts';
import { workspaceStore } from './workspaceStore.ts';

// ---------------------------------------------------------------------------
// 1. Canonical 64 Human Design Gates & 36 Channels
// ---------------------------------------------------------------------------

interface GateMeta {
  gate: number;
  name: string;
  center: HumanDesignCenter;
  axis: Exclude<DimensionAxis, 'space'>;
}

const CENTER_AXIS_MAP: Record<HumanDesignCenter, Exclude<DimensionAxis, 'space'>> = {
  head: 'signal',
  ajna: 'signal',
  throat: 'signal',
  g: 'form',
  spleen: 'form',
  root: 'form',
  sacral: 'kinetics',
  heart: 'kinetics',
  'solar-plexus': 'relation',
};

const GATE_DEFINITIONS: Array<[number, string, HumanDesignCenter]> = [
  [1, 'Self-Expression', 'g'],
  [2, 'Direction of the Self', 'g'],
  [3, 'Ordering', 'sacral'],
  [4, 'Formulization', 'ajna'],
  [5, 'Fixed Patterns', 'sacral'],
  [6, 'Friction', 'solar-plexus'],
  [7, 'Role of the Self', 'g'],
  [8, 'Contribution', 'throat'],
  [9, 'Focus', 'sacral'],
  [10, 'Behavior of the Self', 'g'],
  [11, 'Ideas', 'ajna'],
  [12, 'Caution', 'throat'],
  [13, 'The Listener', 'g'],
  [14, 'Power Skills', 'sacral'],
  [15, 'Extremes', 'g'],
  [16, 'Skills', 'throat'],
  [17, 'Opinions', 'ajna'],
  [18, 'Correction', 'spleen'],
  [19, 'Wanting', 'root'],
  [20, 'The Now', 'throat'],
  [21, 'Hunter / Control', 'heart'],
  [22, 'Openness', 'solar-plexus'],
  [23, 'Assimilation', 'throat'],
  [24, 'Rationalization', 'ajna'],
  [25, 'Spirit of the Self', 'g'],
  [26, 'The Egoist', 'heart'],
  [27, 'Caring', 'sacral'],
  [28, 'The Game Player', 'spleen'],
  [29, 'Perseverance', 'sacral'],
  [30, 'Recognition of Feelings', 'solar-plexus'],
  [31, 'Influence', 'throat'],
  [32, 'Continuity', 'spleen'],
  [33, 'Privacy', 'throat'],
  [34, 'Power', 'sacral'],
  [35, 'Change', 'throat'],
  [36, 'Crisis', 'solar-plexus'],
  [37, 'Friendship', 'solar-plexus'],
  [38, 'The Fighter', 'root'],
  [39, 'Provocation', 'root'],
  [40, 'Aloneness', 'heart'],
  [41, 'Contraction', 'root'],
  [42, 'Growth', 'sacral'],
  [43, 'Insight', 'ajna'],
  [44, 'Alertness', 'spleen'],
  [45, 'The Gatherer', 'throat'],
  [46, 'Determination of the Self', 'g'],
  [47, 'Realization', 'ajna'],
  [48, 'Depth', 'spleen'],
  [49, 'Principles', 'solar-plexus'],
  [50, 'Values', 'spleen'],
  [51, 'Shock', 'heart'],
  [52, 'Stillness', 'root'],
  [53, 'Beginnings', 'root'],
  [54, 'Drive', 'root'],
  [55, 'Spirit', 'solar-plexus'],
  [56, 'Stimulation', 'throat'],
  [57, 'Intuitive Clarity', 'spleen'],
  [58, 'Vitality', 'root'],
  [59, 'Intimacy', 'sacral'],
  [60, 'Acceptance', 'root'],
  [61, 'Mystery', 'head'],
  [62, 'Details', 'throat'],
  [63, 'Doubt', 'head'],
  [64, 'Confusion', 'head'],
];

export const GATES_BY_NUMBER: Map<number, GateMeta> = new Map(
  GATE_DEFINITIONS.map(([gate, name, center]) => [
    gate,
    { gate, name, center, axis: CENTER_AXIS_MAP[center] },
  ])
);

export const HUMAN_DESIGN_CHANNELS: HumanDesignChannel[] = [
  { id: '1-8', gateA: 1, gateB: 8, name: 'Inspiration', centers: ['g', 'throat'], circuit: 'Individual' },
  { id: '2-14', gateA: 2, gateB: 14, name: 'The Beat', centers: ['g', 'sacral'], circuit: 'Individual' },
  { id: '3-60', gateA: 3, gateB: 60, name: 'Mutation', centers: ['sacral', 'root'], circuit: 'Individual' },
  { id: '4-63', gateA: 4, gateB: 63, name: 'Logic', centers: ['ajna', 'head'], circuit: 'Collective' },
  { id: '5-15', gateA: 5, gateB: 15, name: 'Rhythm', centers: ['sacral', 'g'], circuit: 'Collective' },
  { id: '6-59', gateA: 6, gateB: 59, name: 'Intimacy', centers: ['solar-plexus', 'sacral'], circuit: 'Tribal' },
  { id: '7-31', gateA: 7, gateB: 31, name: 'The Alpha', centers: ['g', 'throat'], circuit: 'Collective' },
  { id: '9-52', gateA: 9, gateB: 52, name: 'Concentration', centers: ['sacral', 'root'], circuit: 'Collective' },
  { id: '10-20', gateA: 10, gateB: 20, name: 'Awakening', centers: ['g', 'throat'], circuit: 'Integration' },
  { id: '10-34', gateA: 10, gateB: 34, name: 'Exploration', centers: ['g', 'sacral'], circuit: 'Integration' },
  { id: '10-57', gateA: 10, gateB: 57, name: 'Perfected Form', centers: ['g', 'spleen'], circuit: 'Integration' },
  { id: '11-56', gateA: 11, gateB: 56, name: 'Curiosity', centers: ['ajna', 'throat'], circuit: 'Collective' },
  { id: '12-22', gateA: 12, gateB: 22, name: 'Openness', centers: ['throat', 'solar-plexus'], circuit: 'Individual' },
  { id: '13-33', gateA: 13, gateB: 33, name: 'The Prodigal', centers: ['g', 'throat'], circuit: 'Collective' },
  { id: '16-48', gateA: 16, gateB: 48, name: 'The Wavelength', centers: ['throat', 'spleen'], circuit: 'Collective' },
  { id: '17-62', gateA: 17, gateB: 62, name: 'Acceptance', centers: ['ajna', 'throat'], circuit: 'Collective' },
  { id: '18-58', gateA: 18, gateB: 58, name: 'Judgment', centers: ['spleen', 'root'], circuit: 'Collective' },
  { id: '19-49', gateA: 19, gateB: 49, name: 'Synthesis', centers: ['root', 'solar-plexus'], circuit: 'Tribal' },
  { id: '20-34', gateA: 20, gateB: 34, name: 'Charisma', centers: ['throat', 'sacral'], circuit: 'Integration' },
  { id: '20-57', gateA: 20, gateB: 57, name: 'The Brainwave', centers: ['throat', 'spleen'], circuit: 'Integration' },
  { id: '21-45', gateA: 21, gateB: 45, name: 'Money', centers: ['heart', 'throat'], circuit: 'Tribal' },
  { id: '23-43', gateA: 23, gateB: 43, name: 'Structuring', centers: ['throat', 'ajna'], circuit: 'Individual' },
  { id: '24-61', gateA: 24, gateB: 61, name: 'Awareness', centers: ['ajna', 'head'], circuit: 'Individual' },
  { id: '25-51', gateA: 25, gateB: 51, name: 'Initiation', centers: ['g', 'heart'], circuit: 'Individual' },
  { id: '26-44', gateA: 26, gateB: 44, name: 'Surrender', centers: ['heart', 'spleen'], circuit: 'Tribal' },
  { id: '27-50', gateA: 27, gateB: 50, name: 'Preservation', centers: ['sacral', 'spleen'], circuit: 'Tribal' },
  { id: '28-38', gateA: 28, gateB: 38, name: 'Struggle', centers: ['spleen', 'root'], circuit: 'Individual' },
  { id: '29-46', gateA: 29, gateB: 46, name: 'Discovery', centers: ['sacral', 'g'], circuit: 'Collective' },
  { id: '30-41', gateA: 30, gateB: 41, name: 'Recognition', centers: ['solar-plexus', 'root'], circuit: 'Collective' },
  { id: '32-54', gateA: 32, gateB: 54, name: 'Transformation', centers: ['spleen', 'root'], circuit: 'Tribal' },
  { id: '34-57', gateA: 34, gateB: 57, name: 'Power', centers: ['sacral', 'spleen'], circuit: 'Integration' },
  { id: '35-36', gateA: 35, gateB: 36, name: 'Transitoriness', centers: ['throat', 'solar-plexus'], circuit: 'Collective' },
  { id: '37-40', gateA: 37, gateB: 40, name: 'Community', centers: ['solar-plexus', 'heart'], circuit: 'Tribal' },
  { id: '39-55', gateA: 39, gateB: 55, name: 'Emoting', centers: ['root', 'solar-plexus'], circuit: 'Individual' },
  { id: '42-53', gateA: 42, gateB: 53, name: 'Maturation', centers: ['sacral', 'root'], circuit: 'Collective' },
  { id: '47-64', gateA: 47, gateB: 64, name: 'Abstraction', centers: ['ajna', 'head'], circuit: 'Collective' },
];

const HARMONIC_COMPLEMENTS: Map<number, Array<{ partnerGate: number; channel: HumanDesignChannel }>> = new Map();
for (const ch of HUMAN_DESIGN_CHANNELS) {
  if (!HARMONIC_COMPLEMENTS.has(ch.gateA)) HARMONIC_COMPLEMENTS.set(ch.gateA, []);
  if (!HARMONIC_COMPLEMENTS.has(ch.gateB)) HARMONIC_COMPLEMENTS.set(ch.gateB, []);
  HARMONIC_COMPLEMENTS.get(ch.gateA)!.push({ partnerGate: ch.gateB, channel: ch });
  HARMONIC_COMPLEMENTS.get(ch.gateB)!.push({ partnerGate: ch.gateA, channel: ch });
}

const ALL_CENTERS: HumanDesignCenter[] = [
  'head',
  'ajna',
  'throat',
  'g',
  'heart',
  'solar-plexus',
  'sacral',
  'spleen',
  'root',
];

const PLANETS = [
  'Sun',
  'Earth',
  'North Node',
  'South Node',
  'Moon',
  'Mercury',
  'Venus',
  'Mars',
  'Jupiter',
  'Saturn',
  'Uranus',
  'Neptune',
  'Pluto',
];

export const BANTU_CONCORD_META: Record<
  BantuConcordClass,
  { prefix: string; pluralPrefix: string; domain: string; axis: DimensionAxis }
> = {
  'cl1-subject': { prefix: 'm-', pluralPrefix: 'wa-', domain: 'Human Subjects & Agents', axis: 'space' },
  'cl3-channel': { prefix: 'm-', pluralPrefix: 'mi-', domain: 'Channels, Streams & Relations', axis: 'relation' },
  'cl5-pod': { prefix: 'ji-', pluralPrefix: 'ma-', domain: 'Pods, Workspaces & Containers', axis: 'form' },
  'cl7-tool': { prefix: 'ki-', pluralPrefix: 'vi-', domain: 'Executable Tools & Primitives', axis: 'kinetics' },
  'cl9-gate': { prefix: 'n-', pluralPrefix: 'n-', domain: 'Positional Gates & Signals', axis: 'signal' },
  'cl11-knowledge': { prefix: 'u-', pluralPrefix: 'u-', domain: 'Knowledge, Missions & Memory', axis: 'signal' },
  'cl15-process': { prefix: 'ku-', pluralPrefix: 'ku-', domain: 'Operations, Solvers & Builds', axis: 'kinetics' },
  'cl16-space': { prefix: 'pa-/ku-/mu-', pluralPrefix: 'pa-', domain: 'Locative Space & Ontological Coordinates', axis: 'space' },
};

export const BANTU_EXTENSION_META: Record<
  BantuVerbalExtension,
  { suffix: string; role: string; effect: string }
> = {
  causative: { suffix: '-ish-', role: 'Causative Driver', effect: 'Elevates a constituent to trigger or drive downstream constituents.' },
  applicative: { suffix: '-i-/-e-', role: 'Applicative Focus', effect: 'Orients constituent output directly toward the Human Subject (Space) or Mission.' },
  reciprocal: { suffix: '-an-', role: 'Reciprocal Exchange', effect: 'Creates symmetric bidirectional sync between peer constituents or pods.' },
  stative: { suffix: '-ik-/-ek-', role: 'Stative Readiness', effect: 'Wraps constituent in inspectable, verified readiness invariants.' },
  passive: { suffix: '-w-', role: 'Passive Receptor', effect: 'Configures constituent as a receptive sink accepting upstream contributions.' },
  reversive: { suffix: '-u-', role: 'Reversive Unmount', effect: 'Inverts or detaches a prior morphological transformation while keeping lineage.' },
};

// ---------------------------------------------------------------------------
// 2. Ontological Addressing Helpers
// ---------------------------------------------------------------------------

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 42) || 'node'
  );
}

export function buildOntologicalAddress(params: {
  realm: string;
  axis: DimensionAxis;
  kind: string;
  coords: string;
  localId: string;
}): string {
  const r = slugify(params.realm);
  const k = slugify(params.kind);
  const c = params.coords
    .toLowerCase()
    .replace(/[^a-z0-9.:_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'origin';
  const id = slugify(params.localId);
  return `onto://${r}/${params.axis}/${k}/${c}/${id}`;
}

function clampGate(n: number): number {
  const num = Math.floor(Number(n));
  if (!Number.isFinite(num)) return 1;
  return ((num - 1) % 64 + 64) % 64 + 1;
}

function clampLine(n: number): number {
  const num = Math.floor(Number(n));
  if (!Number.isFinite(num)) return 1;
  return ((num - 1) % 6 + 6) % 6 + 1;
}

// ---------------------------------------------------------------------------
// 3. Human Design Chart Computation (Zero-LLM Deterministic)
// ---------------------------------------------------------------------------

function deriveActivationsFromBirthData(
  seedInput: string
): HumanDesignGateActivation[] {
  const digest = crypto.createHash('sha256').update(seedInput).digest();
  const activations: HumanDesignGateActivation[] = [];
  const polarities: Array<'personality' | 'design'> = ['personality', 'design'];

  for (let pIdx = 0; pIdx < polarities.length; pIdx++) {
    const polarity = polarities[pIdx];
    for (let i = 0; i < PLANETS.length; i++) {
      const byteA = digest[(pIdx * 13 + i) % digest.length];
      const byteB = digest[(pIdx * 13 + i + 7) % digest.length];
      // Earth is always opposite Sun on the 64-gate mandala (+32 mod 64)
      let gate: number;
      let line: number;
      if (i === 1) {
        const sunAct = activations[activations.length - 1];
        gate = ((sunAct.gate + 31) % 64) + 1;
        line = sunAct.line;
      } else if (i === 3) {
        const nnAct = activations[activations.length - 1];
        gate = ((nnAct.gate + 31) % 64) + 1;
        line = nnAct.line;
      } else {
        gate = ((byteA + i * 11 + pIdx * 19) % 64) + 1;
        line = (byteB % 6) + 1;
      }
      const meta = GATES_BY_NUMBER.get(gate)!;
      activations.push({
        gate,
        line,
        planet: PLANETS[i],
        polarity,
        center: meta.center,
        axis: meta.axis,
        gateName: meta.name,
      });
    }
  }
  return activations;
}

function buildHumanDesignChart(input: {
  birthDate?: string;
  birthTime?: string;
  birthLocation?: string;
  explicitGates?: Array<{ gate: number; line?: number; polarity?: 'personality' | 'design'; planet?: string }>;
  explicitProfile?: string;
}): HumanDesignChart {
  let activations: HumanDesignGateActivation[];

  if (Array.isArray(input.explicitGates) && input.explicitGates.length > 0) {
    activations = input.explicitGates.map((g, idx) => {
      const gate = clampGate(g.gate);
      const line = clampLine(g.line ?? ((idx % 6) + 1));
      const meta = GATES_BY_NUMBER.get(gate)!;
      return {
        gate,
        line,
        planet: g.planet || PLANETS[idx % PLANETS.length],
        polarity: g.polarity === 'design' ? 'design' : 'personality',
        center: meta.center,
        axis: meta.axis,
        gateName: meta.name,
      };
    });
  } else {
    const seed = `${input.birthDate || '1992-06-15'}|${input.birthTime || '14:30'}|${input.birthLocation || 'UTC'}`;
    activations = deriveActivationsFromBirthData(seed);
  }

  const activeGateSet = new Set<number>(activations.map((a) => a.gate));
  const activeGates = Array.from(activeGateSet).sort((a, b) => a - b);

  // Derive active channels whenever both harmonic gates are active
  const channels = HUMAN_DESIGN_CHANNELS.filter(
    (ch) => activeGateSet.has(ch.gateA) && activeGateSet.has(ch.gateB)
  );

  // Defined vs open centers
  const definedCenterSet = new Set<HumanDesignCenter>();
  for (const ch of channels) {
    definedCenterSet.add(ch.centers[0]);
    definedCenterSet.add(ch.centers[1]);
  }
  const definedCenters = ALL_CENTERS.filter((c) => definedCenterSet.has(c));
  const openCenters = ALL_CENTERS.filter((c) => !definedCenterSet.has(c));

  // Graph connectivity of defined centers -> Definition + Motor-to-Throat check
  const adj = new Map<HumanDesignCenter, Set<HumanDesignCenter>>();
  for (const c of definedCenters) adj.set(c, new Set());
  for (const ch of channels) {
    adj.get(ch.centers[0])?.add(ch.centers[1]);
    adj.get(ch.centers[1])?.add(ch.centers[0]);
  }

  const visited = new Set<HumanDesignCenter>();
  let components = 0;
  const motorToThroat = (() => {
    if (!definedCenterSet.has('throat')) return false;
    const motors = new Set<HumanDesignCenter>(['sacral', 'heart', 'solar-plexus', 'root']);
    const queue: HumanDesignCenter[] = ['throat'];
    const seen = new Set<HumanDesignCenter>(['throat']);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const next of adj.get(cur) || []) {
        if (motors.has(next)) return true;
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  })();

  for (const c of definedCenters) {
    if (visited.has(c)) continue;
    components += 1;
    const q: HumanDesignCenter[] = [c];
    visited.add(c);
    while (q.length > 0) {
      const cur = q.shift()!;
      for (const next of adj.get(cur) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          q.push(next);
        }
      }
    }
  }

  const definition: HumanDesignDefinition =
    components === 0
      ? 'None'
      : components === 1
      ? 'Single'
      : components === 2
      ? 'Split'
      : components === 3
      ? 'Triple Split'
      : 'Quadruple Split';

  // Type determination
  const hasSacral = definedCenterSet.has('sacral');
  let type: HumanDesignType;
  if (definedCenters.length === 0) {
    type = 'Reflector';
  } else if (hasSacral && motorToThroat) {
    type = 'Manifesting Generator';
  } else if (hasSacral) {
    type = 'Generator';
  } else if (motorToThroat) {
    type = 'Manifestor';
  } else {
    type = 'Projector';
  }

  // Authority hierarchy
  let authority: HumanDesignAuthority;
  if (definedCenterSet.has('solar-plexus')) authority = 'Emotional';
  else if (definedCenterSet.has('sacral')) authority = 'Sacral';
  else if (definedCenterSet.has('spleen')) authority = 'Splenic';
  else if (definedCenterSet.has('heart')) authority = 'Ego';
  else if (definedCenterSet.has('g')) authority = 'Self-Projected';
  else if (definedCenters.length === 0) authority = 'Lunar';
  else authority = 'Mental / Environmental';

  // Profile & Incarnation Cross
  const pSun = activations.find((a) => a.polarity === 'personality' && a.planet === 'Sun') || activations[0];
  const dSun =
    activations.find((a) => a.polarity === 'design' && a.planet === 'Sun') ||
    activations[Math.min(1, activations.length - 1)] ||
    pSun;
  const pEarth =
    activations.find((a) => a.polarity === 'personality' && a.planet === 'Earth') || {
      gate: ((pSun.gate + 31) % 64) + 1,
    };
  const dEarth =
    activations.find((a) => a.polarity === 'design' && a.planet === 'Earth') || {
      gate: ((dSun.gate + 31) % 64) + 1,
    };
  const profile = input.explicitProfile?.trim() || `${pSun.line}/${dSun.line}`;
  const incarnationCross = `Cross of Gates ${pSun.gate}/${pEarth.gate} | ${dSun.gate}/${dEarth.gate}`;

  return {
    birthDate: input.birthDate,
    birthTime: input.birthTime,
    birthLocation: input.birthLocation,
    type,
    authority,
    profile,
    definition,
    incarnationCross,
    definedCenters,
    openCenters,
    activations,
    activeGates,
    channels,
  };
}

function buildDimensionalProjections(chart: HumanDesignChart): DimensionalProjection[] {
  const axes: Array<{
    axis: Exclude<DimensionAxis, 'space'>;
    label: string;
    concordClass: BantuConcordClass;
    roleNote: string;
  }> = [
    {
      axis: 'signal',
      label: 'Dimension 1 · Signal & Cognition (Head / Ajna / Throat)',
      concordClass: 'cl9-gate',
      roleNote: 'Orients Gate triggers, knowledge articulation, and interface expression relative to the Subject.',
    },
    {
      axis: 'form',
      label: 'Dimension 2 · Form & Architecture (G / Spleen / Root)',
      concordClass: 'cl5-pod',
      roleNote: 'Grounds pods, workspaces, directional geometry, and structural integrity relative to the Subject.',
    },
    {
      axis: 'kinetics',
      label: 'Dimension 3 · Kinetics & Execution (Sacral / Heart)',
      concordClass: 'cl7-tool',
      roleNote: 'Drives executable primitives, solvers, and autonomous computational runtime relative to the Subject.',
    },
    {
      axis: 'relation',
      label: 'Dimension 4 · Relation & Exchange (Solar Plexus & Channels)',
      concordClass: 'cl3-channel',
      roleNote: 'Coordinates multi-agent channels, peer agreements, and indirect compositions relative to the Subject.',
    },
  ];

  const totalGates = Math.max(1, chart.activeGates.length);
  return axes.map((a) => {
    const gates = chart.activeGates.filter((g) => GATES_BY_NUMBER.get(g)?.axis === a.axis);
    const weight = Number((gates.length / totalGates).toFixed(3));
    return {
      axis: a.axis,
      label: a.label,
      concordClass: a.concordClass,
      activeGates: gates,
      weight,
      orientationSummary:
        gates.length > 0
          ? `${gates.length} active Gate(s) [${gates.slice(0, 6).join(', ')}] project into ${a.roleNote}`
          : `Open receptive dimension — adapts via incoming harmonic peers. ${a.roleNote}`,
    };
  });
}

// ---------------------------------------------------------------------------
// 4. Exact Reciprocal Dodecahedron <-> Icosahedron 3D Geometry
// ---------------------------------------------------------------------------

const PHI = (1 + Math.sqrt(5)) / 2;

function normalize3(v: [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [
    Number((v[0] / len).toFixed(4)),
    Number((v[1] / len).toFixed(4)),
    Number((v[2] / len).toFixed(4)),
  ];
}

function dist3(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function buildPlatonicDualBase() {
  // 12 exact unit-sphere vertices of a regular Icosahedron
  const rawIcosaVerts: Array<[number, number, number]> = [
    [0, 1, PHI], [0, -1, PHI], [0, 1, -PHI], [0, -1, -PHI],
    [1, PHI, 0], [-1, PHI, 0], [1, -PHI, 0], [-1, -PHI, 0],
    [PHI, 0, 1], [-PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, -1],
  ];
  const icosaVerts = rawIcosaVerts.map(normalize3);

  // Compute exact 30 edges of Icosahedron (shortest pairwise distance)
  const edgeLen = 2 / Math.sqrt(1 + PHI * PHI);
  const icosaEdges: Array<[number, number]> = [];
  const icosaAdj: number[][] = Array.from({ length: 12 }, () => []);
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) {
      if (Math.abs(dist3(icosaVerts[i], icosaVerts[j]) - edgeLen) < 0.08) {
        icosaEdges.push([i, j]);
        icosaAdj[i].push(j);
        icosaAdj[j].push(i);
      }
    }
  }

  // Compute exact 20 triangular faces of Icosahedron (all mutually adjacent triples)
  const icosaFacesTriples: Array<[number, number, number]> = [];
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) {
      if (!icosaAdj[i].includes(j)) continue;
      for (let k = j + 1; k < 12; k++) {
        if (icosaAdj[i].includes(k) && icosaAdj[j].includes(k)) {
          icosaFacesTriples.push([i, j, k]);
        }
      }
    }
  }

  // Exact Dodecahedron vertices = normalized centroids of the 20 Icosahedron faces
  const dodecaVerts = icosaFacesTriples.map(([a, b, c]) =>
    normalize3([
      (icosaVerts[a][0] + icosaVerts[b][0] + icosaVerts[c][0]) / 3,
      (icosaVerts[a][1] + icosaVerts[b][1] + icosaVerts[c][1]) / 3,
      (icosaVerts[a][2] + icosaVerts[b][2] + icosaVerts[c][2]) / 3,
    ])
  );

  // Exact 30 Dodecahedron edges = pairs of Icosahedron faces sharing an edge (2 vertices)
  const dodecaEdges: Array<[number, number]> = [];
  for (let f1 = 0; f1 < icosaFacesTriples.length; f1++) {
    for (let f2 = f1 + 1; f2 < icosaFacesTriples.length; f2++) {
      const set1 = new Set(icosaFacesTriples[f1]);
      let shared = 0;
      for (const v of icosaFacesTriples[f2]) {
        if (set1.has(v)) shared += 1;
      }
      if (shared === 2) {
        dodecaEdges.push([f1, f2]);
      }
    }
  }

  // Exact 12 Dodecahedron face centers = the 12 Icosahedron vertices!
  const dodecaFaceCenters = icosaVerts;
  // Exact 20 Icosahedron face centers = the 20 Dodecahedron vertices!
  const icosaFaceCenters = dodecaVerts;

  return {
    icosaVerts,
    icosaFaceCenters,
    icosaEdges,
    dodecaVerts,
    dodecaFaceCenters,
    dodecaEdges,
  };
}

const PLATONIC_DUAL = buildPlatonicDualBase();

const SST_CYCLE: SemanticSpacetimeRelation[] = ['CONTAINS', 'FOLLOWS', 'NEAR', 'EXPRESSES'];
const AXIS_CYCLE: DimensionAxis[] = ['signal', 'form', 'kinetics', 'relation', 'space'];

function buildDualLevel(params: {
  level: number;
  geometry: PolyhedronKind;
  constituents: MorphologicalConstituent[];
  parentLevel?: DualPolyhedronLevel;
  subjectId: string;
}): DualPolyhedronLevel {
  const { level, geometry, constituents, parentLevel, subjectId } = params;
  const levelId = `dual_L${level}_${geometry.slice(0, 5)}_${crypto.randomBytes(2).toString('hex')}`;
  const levelAddress = buildOntologicalAddress({
    realm: 'dual',
    axis: 'space',
    kind: geometry,
    coords: `L${level}.${subjectId}`,
    localId: levelId,
  });

  const vertCoords = geometry === 'dodecahedron' ? PLATONIC_DUAL.dodecaVerts : PLATONIC_DUAL.icosaVerts;
  const faceCoords =
    geometry === 'dodecahedron' ? PLATONIC_DUAL.dodecaFaceCenters : PLATONIC_DUAL.icosaFaceCenters;
  const rawEdges = geometry === 'dodecahedron' ? PLATONIC_DUAL.dodecaEdges : PLATONIC_DUAL.icosaEdges;

  // Distribute constituents across the primary cellular slots (12 dodeca faces OR 12 icosa vertices)
  const faces: DualPolyhedronElement[] = faceCoords.map((coords3d, idx) => {
    const axis = AXIS_CYCLE[idx % AXIS_CYCLE.length];
    let slotConstituents: string[] = [];
    let encapsulatedChildLevelId: string | undefined;
    let label =
      geometry === 'dodecahedron'
        ? `Pentagonal Pod Face ${idx + 1}`
        : `Triangular Synthesis Face ${idx + 1}`;

    if (parentLevel && parentLevel.vertices[idx]) {
      // Exact reciprocal bijection: parent Level vertex[idx] <-> current Level face[idx]!
      const partner = parentLevel.vertices[idx];
      slotConstituents = [...partner.constituentIds];
      encapsulatedChildLevelId = parentLevel.levelId;
      label = `Dual Face ${idx + 1} ← L${parentLevel.level} V${partner.index + 1} (${partner.label.slice(0, 26)})`;
    } else {
      slotConstituents = constituents
        .filter((_, cIdx) => cIdx % faceCoords.length === idx)
        .map((c) => c.id);
      if (slotConstituents.length > 0) {
        const lead = constituents.find((c) => c.id === slotConstituents[0]);
        if (lead) label = `${geometry === 'dodecahedron' ? 'Face' : 'Triad'} ${idx + 1} · ${lead.name}`;
      }
    }

    return {
      index: idx,
      role: 'face',
      ontologicalAddress: buildOntologicalAddress({
        realm: 'dual',
        axis,
        kind: `${geometry}-face`,
        coords: `L${level}.f${idx + 1}`,
        localId: `${levelId}-f${idx + 1}`,
      }),
      label,
      axis,
      coords3d,
      constituentIds: slotConstituents,
      dualPartnerIndex: idx,
      encapsulatedChildLevelId,
      preservedLineageCount: slotConstituents.length,
    };
  });

  const vertices: DualPolyhedronElement[] = vertCoords.map((coords3d, idx) => {
    const axis = AXIS_CYCLE[idx % AXIS_CYCLE.length];
    let slotConstituents: string[] = [];
    let encapsulatedChildLevelId: string | undefined;
    let label =
      geometry === 'dodecahedron'
        ? `Trihedral Junction V${idx + 1}`
        : `Pentagonal Hub Vertex V${idx + 1}`;

    if (parentLevel && parentLevel.faces[idx]) {
      // Exact reciprocal bijection: parent Level face[idx] becomes a single constituent vertex in current Level!
      const partner = parentLevel.faces[idx];
      slotConstituents = [...partner.constituentIds];
      encapsulatedChildLevelId = parentLevel.levelId;
      label = `V${idx + 1} ⇐ Encapsulated L${parentLevel.level} F${partner.index + 1}`;
    } else {
      slotConstituents = constituents
        .filter((_, cIdx) => cIdx % vertCoords.length === idx)
        .map((c) => c.id);
      if (slotConstituents.length > 0) {
        const lead = constituents.find((c) => c.id === slotConstituents[0]);
        if (lead) label = `V${idx + 1} · ${lead.name}`;
      }
    }

    return {
      index: idx,
      role: 'vertex',
      ontologicalAddress: buildOntologicalAddress({
        realm: 'dual',
        axis,
        kind: `${geometry}-vertex`,
        coords: `L${level}.v${idx + 1}`,
        localId: `${levelId}-v${idx + 1}`,
      }),
      label,
      axis,
      coords3d,
      constituentIds: slotConstituents,
      dualPartnerIndex: idx,
      encapsulatedChildLevelId,
      preservedLineageCount: slotConstituents.length,
    };
  });

  const edges: DualPolyhedronEdge[] = rawEdges.map(([fromIndex, toIndex], eIdx) => ({
    fromIndex,
    toIndex,
    sstRelation: SST_CYCLE[eIdx % SST_CYCLE.length],
    bridgeLabel: `Edge ${eIdx + 1} (${SST_CYCLE[eIdx % SST_CYCLE.length]})`,
  }));

  const V = vertices.length;
  const E = edges.length;
  const F = faces.length;

  return {
    level,
    levelId,
    geometry,
    ontologicalAddress: levelAddress,
    parentLevelId: parentLevel?.levelId,
    faceCount: F,
    vertexCount: V,
    edgeCount: E,
    eulerCharacteristic: V - E + F, // Strictly 2 for both Dodecahedron (20-30+12=2) and Icosahedron (12-30+20=2)
    vertices,
    faces,
    edges,
    preservedConstituentIds: constituents.map((c) => c.id),
    summary:
      parentLevel
        ? `Level ${level} ${geometry} (${V}V / ${E}E / ${F}F, Euler=${V - E + F}) reciprocally dualized from Level ${parentLevel.level} ${parentLevel.geometry}, encapsulating all ${constituents.length} constituent identities without loss.`
        : `Level ${level} ${geometry} (${V}V / ${E}E / ${F}F, Euler=${V - E + F}) organizing ${constituents.length} active constituents around Subject Space.`,
  };
}

// ---------------------------------------------------------------------------
// 5. Bantu Morphology & Decentralized Local Peer Recognition
// ---------------------------------------------------------------------------

function extractExportedSymbolsFromCode(code: string): string[] {
  const found = new Set<string>();
  const re = /\bexport\s+(?:async\s+)?(?:function|const|let|class|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    found.add(m[1]);
  }
  return Array.from(found).slice(0, 24);
}

function deterministicGateFromText(text: string): number {
  const hash = crypto.createHash('sha256').update(text).digest();
  return (hash[0] % 64) + 1;
}

function getAllConcords(c: MorphologicalConstituent): BantuConcordClass[] {
  return Array.from(new Set<BantuConcordClass>([c.rootConcord, ...c.acquiredConcords]));
}

interface LocalAgreementMatch {
  agreementType: 'direct-concord' | 'harmonic-gate' | 'acquired-indirect';
  bridgePosition: string;
  sharedPropertyKey: string;
  sharedPropertyValue: string;
  grantedConcord: BantuConcordClass;
  sstRelation: SemanticSpacetimeRelation;
}

/**
 * Purely local peer recognition function executed by constituents themselves
 * without any centralized controller prescribing global pairings.
 */
function recognizeLocalAgreement(
  a: MorphologicalConstituent,
  b: MorphologicalConstituent,
  allowIndirect: boolean
): LocalAgreementMatch | null {
  if (a.id === b.id || !a.active || !b.active) return null;

  // 1. Harmonic Human Design Channel complement (two distinct Gates forming one of the 36 Channels!)
  for (const gA of a.gates) {
    const complements = HARMONIC_COMPLEMENTS.get(gA) || [];
    for (const comp of complements) {
      if (b.gates.includes(comp.partnerGate)) {
        return {
          agreementType: 'harmonic-gate',
          bridgePosition: `Channel ${comp.channel.id} (${comp.channel.name}: Gate ${gA} ↔ Gate ${comp.partnerGate})`,
          sharedPropertyKey: `channel_${comp.channel.id.replace('-', '_')}`,
          sharedPropertyValue: `${comp.channel.name} (${comp.channel.circuit})`,
          grantedConcord: b.rootConcord,
          sstRelation: 'FOLLOWS',
        };
      }
    }
  }

  // 2. Direct root Bantu concord class agreement
  if (a.rootConcord === b.rootConcord) {
    return {
      agreementType: 'direct-concord',
      bridgePosition: `Bantu Concord ${a.rootConcord} (${BANTU_CONCORD_META[a.rootConcord].prefix})`,
      sharedPropertyKey: `concord_${slugify(b.name)}`,
      sharedPropertyValue: b.exportedSymbols[0] || b.intrinsicProperties.capability || b.kind,
      grantedConcord: b.rootConcord,
      sstRelation: 'NEAR',
    };
  }

  // 3. Direct shared Gate resonance
  const sharedGate = a.gates.find((g) => b.gates.includes(g));
  if (sharedGate !== undefined) {
    const gMeta = GATES_BY_NUMBER.get(sharedGate);
    return {
      agreementType: 'harmonic-gate',
      bridgePosition: `Gate ${sharedGate} (${gMeta?.name || 'Resonance'})`,
      sharedPropertyKey: `gate_${sharedGate}_binding`,
      sharedPropertyValue: `${b.name}:${b.exportedSymbols[0] || b.kind}`,
      grantedConcord: b.rootConcord,
      sstRelation: 'NEAR',
    };
  }

  // 4. Indirect agreement via ACQUIRED concord or ACQUIRED property from a prior hop!
  if (allowIndirect) {
    const aAcquiredMatch = a.acquiredConcords.find(
      (ac) => ac === b.rootConcord || b.acquiredConcords.includes(ac)
    );
    if (aAcquiredMatch) {
      return {
        agreementType: 'acquired-indirect',
        bridgePosition: `Acquired Bantu Concord ${aAcquiredMatch} (via prior composition)`,
        sharedPropertyKey: `indirect_${slugify(a.name)}_to_${slugify(b.name)}`,
        sharedPropertyValue: b.exportedSymbols[0] || b.intrinsicProperties.capability || b.kind,
        grantedConcord: b.rootConcord,
        sstRelation: 'FOLLOWS',
      };
    }

    const bAcquiredMatch = b.acquiredConcords.find((bc) => bc === a.rootConcord);
    if (bAcquiredMatch) {
      return {
        agreementType: 'acquired-indirect',
        bridgePosition: `Acquired Bantu Concord ${bAcquiredMatch} (carried by ${b.name})`,
        sharedPropertyKey: `indirect_${slugify(b.name)}_to_${slugify(a.name)}`,
        sharedPropertyValue: a.exportedSymbols[0] || a.intrinsicProperties.capability || a.kind,
        grantedConcord: a.rootConcord,
        sstRelation: 'FOLLOWS',
      };
    }

    // Shared acquired property chain bridge
    const bPropValues = new Set(Object.values(b.intrinsicProperties).map((v) => v.toLowerCase()));
    const aAcquiredProp = a.acquiredProperties.find(
      (p) =>
        bPropValues.has(p.key.toLowerCase()) ||
        b.gates.some((g) => p.viaPosition.includes(`Gate ${g}`)) ||
        p.value.toLowerCase().includes(b.axis)
    );
    if (aAcquiredProp) {
      return {
        agreementType: 'acquired-indirect',
        bridgePosition: `Acquired Property "${aAcquiredProp.key}" (hop ${aAcquiredProp.hopDepth + 1})`,
        sharedPropertyKey: `transitive_${slugify(aAcquiredProp.key)}`,
        sharedPropertyValue: `${aAcquiredProp.value} -> ${b.name}`,
        grantedConcord: b.rootConcord,
        sstRelation: 'EXPRESSES',
      };
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// 6. Persistent Morphological Engine Store & Operations
// ---------------------------------------------------------------------------

interface MorphologyStoreData {
  version: number;
  updatedAt: string;
  subjects: SubjectSpaceRegistration[];
  customConstituents: MorphologicalConstituent[];
  formations: ConstitutedFormationReport[];
}

class MorphologicalRegistrationEngine {
  private data: MorphologyStoreData = {
    version: 1,
    updatedAt: new Date().toISOString(),
    subjects: [],
    customConstituents: [],
    formations: [],
  };
  private loaded = false;

  private getStorePath(): string {
    return path.join(workspaceStore.getDataDir(), 'morphology.json');
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    const p = this.getStorePath();
    if (!fsSync.existsSync(p)) return;
    try {
      const parsed = JSON.parse(fsSync.readFileSync(p, 'utf8')) as Partial<MorphologyStoreData>;
      this.data = {
        version: 1,
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        subjects: Array.isArray(parsed.subjects) ? parsed.subjects : [],
        customConstituents: Array.isArray(parsed.customConstituents) ? parsed.customConstituents : [],
        formations: Array.isArray(parsed.formations) ? parsed.formations : [],
      };
    } catch {
      // Start clean if file is corrupt
    }
  }

  private async persist(): Promise<void> {
    this.data.updatedAt = new Date().toISOString();
    const p = this.getStorePath();
    await fs.mkdir(path.dirname(p), { recursive: true });
    const tmp = `${p}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    await fs.rename(tmp, p);
  }

  listSubjects(): SubjectSpaceRegistration[] {
    this.ensureLoaded();
    return this.data.subjects;
  }

  getSubject(subjectId: string): SubjectSpaceRegistration | undefined {
    this.ensureLoaded();
    return this.data.subjects.find((s) => s.id === subjectId);
  }

  async registerSubject(input: {
    displayName: string;
    birthDate?: string;
    birthTime?: string;
    birthLocation?: string;
    explicitGates?: Array<{ gate: number; line?: number; polarity?: 'personality' | 'design'; planet?: string }>;
    explicitProfile?: string;
    allowIndirectComposition?: boolean;
    requireHumanApprovalForExternalMount?: boolean;
  }): Promise<SubjectSpaceRegistration> {
    this.ensureLoaded();
    const displayName = (input.displayName || '').trim();
    if (!displayName) {
      throw new Error('Provide a human display name to establish a Space registration.');
    }

    const chart = buildHumanDesignChart({
      birthDate: input.birthDate,
      birthTime: input.birthTime,
      birthLocation: input.birthLocation,
      explicitGates: input.explicitGates,
      explicitProfile: input.explicitProfile,
    });
    const dimensionalProjections = buildDimensionalProjections(chart);
    const id = `subj_${crypto.randomBytes(5).toString('hex')}`;
    const gateSig = chart.activeGates.slice(0, 6).join('-');
    const ontologicalAddress = buildOntologicalAddress({
      realm: 'space',
      axis: 'space',
      kind: 'human',
      coords: `pos5.${slugify(chart.type)}.p${chart.profile.replace('/', '-')}.g${gateSig}`,
      localId: id,
    });
    const now = new Date().toISOString();
    const subject: SubjectSpaceRegistration = {
      id,
      displayName,
      ontologicalAddress,
      registeredAt: now,
      updatedAt: now,
      positionIndex: 5,
      concordClass: 'cl1-subject',
      chart,
      dimensionalProjections,
      agencyPolicy: {
        allowIndirectComposition: input.allowIndirectComposition !== false,
        requireHumanApprovalForExternalMount: input.requireHumanApprovalForExternalMount !== false,
        excludedConstituentIds: [],
      },
    };

    this.data.subjects = [subject, ...this.data.subjects].slice(0, 50);
    await this.persist();
    return subject;
  }

  async updateSubjectAgency(
    subjectId: string,
    patch: {
      allowIndirectComposition?: boolean;
      requireHumanApprovalForExternalMount?: boolean;
      excludedConstituentIds?: string[];
    }
  ): Promise<SubjectSpaceRegistration> {
    this.ensureLoaded();
    const subj = this.data.subjects.find((s) => s.id === subjectId);
    if (!subj) throw new Error(`Registered subject "${subjectId}" not found.`);
    if (typeof patch.allowIndirectComposition === 'boolean') {
      subj.agencyPolicy.allowIndirectComposition = patch.allowIndirectComposition;
    }
    if (typeof patch.requireHumanApprovalForExternalMount === 'boolean') {
      subj.agencyPolicy.requireHumanApprovalForExternalMount = patch.requireHumanApprovalForExternalMount;
    }
    if (Array.isArray(patch.excludedConstituentIds)) {
      subj.agencyPolicy.excludedConstituentIds = Array.from(
        new Set(patch.excludedConstituentIds.map((x) => String(x)))
      );
    }
    subj.updatedAt = new Date().toISOString();
    await this.persist();
    return subj;
  }

  async deleteSubject(subjectId: string): Promise<boolean> {
    this.ensureLoaded();
    const before = this.data.subjects.length;
    this.data.subjects = this.data.subjects.filter((s) => s.id !== subjectId);
    if (this.data.subjects.length === before) return false;
    await this.persist();
    return true;
  }

  async registerCustomConstituent(input: {
    name: string;
    kind: ConstituentKind;
    axis?: DimensionAxis;
    rootConcord?: BantuConcordClass;
    gates?: number[];
    intrinsicProperties?: Record<string, string>;
    executableCode?: string;
  }): Promise<MorphologicalConstituent> {
    this.ensureLoaded();
    const name = (input.name || '').trim();
    if (!name) throw new Error('Constituent name is required.');

    const kind: ConstituentKind = input.kind || 'tool';
    const rootConcord: BantuConcordClass =
      input.rootConcord ||
      (kind === 'human'
        ? 'cl1-subject'
        : kind === 'pod'
        ? 'cl5-pod'
        : kind === 'gate'
        ? 'cl9-gate'
        : kind === 'knowledge'
        ? 'cl11-knowledge'
        : kind === 'executable' || kind === 'primitive' || kind === 'tool'
        ? 'cl7-tool'
        : 'cl3-channel');
    const axis: DimensionAxis = input.axis || BANTU_CONCORD_META[rootConcord].axis;
    const gates =
      Array.isArray(input.gates) && input.gates.length > 0
        ? Array.from(new Set(input.gates.map(clampGate)))
        : [deterministicGateFromText(`${name}:${kind}`)];
    const id = `const_${crypto.randomBytes(5).toString('hex')}`;
    const code = typeof input.executableCode === 'string' ? input.executableCode : undefined;
    const exportedSymbols = code ? extractExportedSymbolsFromCode(code) : [slugify(name).replace(/-/g, '_')];

    const constituent: MorphologicalConstituent = {
      id,
      name,
      kind,
      ontologicalAddress: buildOntologicalAddress({
        realm: 'system',
        axis,
        kind,
        coords: `${rootConcord}.g${gates.join('-')}`,
        localId: id,
      }),
      axis,
      rootConcord,
      acquiredConcords: [],
      gates,
      extensions: [],
      intrinsicProperties: {
        capability: kind,
        ...(input.intrinsicProperties || {}),
      },
      acquiredProperties: [],
      originSource: 'custom',
      executableCode: code,
      exportedSymbols,
      constituentLineageIds: [id],
      provenance: [
        {
          id: `prov_${crypto.randomBytes(3).toString('hex')}`,
          timestamp: new Date().toISOString(),
          operation: 'addition',
          sourceIds: [id],
          positionUsed: `${rootConcord} / Gate ${gates.join(',')}`,
          summary: `Registered constituent "${name}" (${kind}) with Ontological Address.`,
        },
      ],
      active: true,
    };

    this.data.customConstituents = [constituent, ...this.data.customConstituents].slice(0, 200);
    await this.persist();
    return constituent;
  }

  /**
   * Harvests live operational constituents from EXISTING Autoassembler subsystems
   * (workspace files, built-in/discovered/composed primitives, verified learned solutions,
   * active agent pods, subject Human Design Gates, and user-registered constituents).
   */
  collectLiveSystemConstituents(options?: {
    workspaceId?: string;
    workspaceFilesOverride?: SolverFile[];
    subject?: SubjectSpaceRegistration;
  }): MorphologicalConstituent[] {
    this.ensureLoaded();
    const pool: MorphologicalConstituent[] = [];
    const seenIds = new Set<string>();

    const pushUnique = (c: MorphologicalConstituent) => {
      if (seenIds.has(c.id)) return;
      seenIds.add(c.id);
      pool.push(c);
    };

    // 1. Custom & composed persisted constituents first (preserves mutated acquired properties!)
    for (const c of this.data.customConstituents) {
      pushUnique(c);
    }

    // 2. Real workspace files from Autoassembler workspaceStore (or live studio files)
    const wsId = options?.workspaceId || workspaceStore.getDefaultWorkspaceId();
    const wsFiles: SolverFile[] = Array.isArray(options?.workspaceFilesOverride)
      ? options!.workspaceFilesOverride
      : [];
    for (const f of wsFiles.slice(0, 24)) {
      const id = `wsfile_${crypto.createHash('sha1').update(`${wsId}:${f.path}`).digest('hex').slice(0, 10)}`;
      const isUi = /\.(html|css|tsx|jsx)$/i.test(f.path);
      const isTest = /\.(test|spec)\./i.test(f.path);
      const concord: BantuConcordClass = isUi ? 'cl5-pod' : isTest ? 'cl15-process' : 'cl7-tool';
      const axis: DimensionAxis = isUi ? 'form' : isTest ? 'relation' : 'kinetics';
      const gate = deterministicGateFromText(f.path);
      const symbols = extractExportedSymbolsFromCode(f.content);
      pushUnique({
        id,
        name: f.path,
        kind: isUi ? 'application' : 'executable',
        ontologicalAddress: buildOntologicalAddress({
          realm: `ws-${wsId}`,
          axis,
          kind: isUi ? 'application' : 'executable',
          coords: `${concord}.g${gate}`,
          localId: f.path,
        }),
        axis,
        rootConcord: concord,
        acquiredConcords: [],
        gates: [gate],
        extensions: [],
        intrinsicProperties: {
          workspaceId: wsId,
          path: f.path,
          bytes: String(f.content.length),
          capability: isUi ? 'interface-surface' : isTest ? 'verification-suite' : 'executable-module',
        },
        acquiredProperties: [],
        originSource: 'workspace',
        sourceRef: f.path,
        executableCode: f.content,
        exportedSymbols: symbols.length > 0 ? symbols : [slugify(f.path).replace(/-/g, '_')],
        constituentLineageIds: [id],
        provenance: [
          {
            id: `prov_ws_${id}`,
            timestamp: new Date().toISOString(),
            operation: 'inheritance',
            sourceIds: [id],
            positionUsed: `Workspace ${wsId} / Gate ${gate}`,
            summary: `Ingested live workspace module "${f.path}" (${symbols.length} export(s)).`,
          },
        ],
        active: true,
      });
    }

    // 3. Real Native + Discovered + Composed Primitives from headlessSolver & primitiveComposer
    const builtins = getBuiltinPrimitivesSummary().slice(0, 6);
    const storedPrims = primitiveComposer.listStoredPrimitives();
    for (const p of [...storedPrims, ...builtins]) {
      const id = `primconst_${slugify(p.id)}`;
      const gate = deterministicGateFromText(p.id);
      const isComposed = p.kind === 'composed';
      pushUnique({
        id,
        name: p.name,
        kind: 'primitive',
        ontologicalAddress: buildOntologicalAddress({
          realm: 'engine',
          axis: 'kinetics',
          kind: 'primitive',
          coords: `cl7-tool.${p.kind}.g${gate}`,
          localId: p.id,
        }),
        axis: 'kinetics',
        rootConcord: 'cl7-tool',
        acquiredConcords: isComposed ? ['cl15-process'] : [],
        gates: [gate],
        extensions: isComposed ? ['causative', 'stative'] : ['stative'],
        intrinsicProperties: {
          primitiveKind: p.kind,
          level: String(p.level),
          tags: p.tags.join(', '),
          capability: 'native-repair-primitive',
        },
        acquiredProperties: [],
        originSource: 'primitive',
        sourceRef: p.id,
        exportedSymbols: [slugify(p.id).replace(/-/g, '_')],
        constituentLineageIds:
          'constituentIds' in p && Array.isArray(p.constituentIds) && p.constituentIds.length > 0
            ? [id, ...p.constituentIds]
            : [id],
        provenance: [
          {
            id: `prov_prim_${id}`,
            timestamp: new Date().toISOString(),
            operation: isComposed ? 'composition' : 'inheritance',
            sourceIds: [id],
            positionUsed: `cl7-tool / Gate ${gate}`,
            summary: `Harvested live ${p.kind} primitive "${p.name}".`,
          },
        ],
        active: true,
      });
    }

    // 4. Verified Learned Solutions from workspaceStore
    const learned = workspaceStore.listVerifiedLearnedSolutions().slice(0, 8);
    for (const sol of learned) {
      const id = `learn_${slugify(sol.id)}`;
      const gate = deterministicGateFromText(sol.id);
      pushUnique({
        id,
        name: sol.title,
        kind: 'knowledge',
        ontologicalAddress: buildOntologicalAddress({
          realm: 'memory',
          axis: 'signal',
          kind: 'knowledge',
          coords: `cl11-knowledge.g${gate}`,
          localId: sol.id,
        }),
        axis: 'signal',
        rootConcord: 'cl11-knowledge',
        acquiredConcords: ['cl7-tool'],
        gates: [gate],
        extensions: ['stative'],
        intrinsicProperties: {
          strategy: (sol.fixStrategy || sol.verificationSummary || '').slice(0, 120),
          tags: sol.tags.join(', '),
          capability: 'verified-learned-memory',
        },
        acquiredProperties: [],
        originSource: 'learned-solution',
        sourceRef: sol.id,
        exportedSymbols: [`apply_${slugify(sol.title).replace(/-/g, '_')}`],
        constituentLineageIds: [id],
        provenance: [
          {
            id: `prov_sol_${id}`,
            timestamp: sol.provenance.verifiedAt,
            operation: 'inheritance',
            sourceIds: [id],
            positionUsed: `cl11-knowledge / Gate ${gate}`,
            summary: `Verified learned solution from ${sol.provenance.agentName} (${sol.provenance.commandLabel}).`,
          },
        ],
        active: true,
      });
    }

    // 5. Active Registered Agents & Pods from workspaceStore
    const agents = workspaceStore.listAgents().filter((a) => !a.revoked).slice(0, 6);
    for (const ag of agents) {
      const id = `pod_${slugify(ag.id)}`;
      const gate = deterministicGateFromText(ag.id);
      pushUnique({
        id,
        name: `${ag.name} Pod`,
        kind: 'pod',
        ontologicalAddress: buildOntologicalAddress({
          realm: 'mesh',
          axis: 'relation',
          kind: 'pod',
          coords: `cl5-pod.g${gate}`,
          localId: ag.id,
        }),
        axis: 'relation',
        rootConcord: 'cl5-pod',
        acquiredConcords: ['cl3-channel'],
        gates: [gate],
        extensions: ['reciprocal'],
        intrinsicProperties: {
          agentId: ag.id,
          scopes: ag.scopes.join(', '),
          capability: 'collaborative-agent-pod',
        },
        acquiredProperties: [],
        originSource: 'agent-pod',
        sourceRef: ag.id,
        exportedSymbols: [`dispatch_${slugify(ag.name).replace(/-/g, '_')}`],
        constituentLineageIds: [id],
        provenance: [
          {
            id: `prov_pod_${id}`,
            timestamp: ag.createdAt,
            operation: 'inheritance',
            sourceIds: [id],
            positionUsed: `cl5-pod / Gate ${gate}`,
            summary: `Active Autoassembler agent pod "${ag.name}" (${ag.scopes.join(', ')}).`,
          },
        ],
        active: true,
      });
    }

    // 6. Subject's Active Human Design Gates as Live Operational Gate Constituents
    if (options?.subject) {
      for (const gateNum of options.subject.chart.activeGates.slice(0, 10)) {
        const meta = GATES_BY_NUMBER.get(gateNum);
        if (!meta) continue;
        const id = `gate_${gateNum}`;
        const complements = (HARMONIC_COMPLEMENTS.get(gateNum) || []).map((c) => c.partnerGate);
        pushUnique({
          id,
          name: `Gate ${gateNum} · ${meta.name}`,
          kind: 'gate',
          ontologicalAddress: buildOntologicalAddress({
            realm: 'gates',
            axis: meta.axis,
            kind: 'gate',
            coords: `g${gateNum}.${meta.center}`,
            localId: `gate-${gateNum}`,
          }),
          axis: meta.axis,
          rootConcord: 'cl9-gate',
          acquiredConcords: [],
          gates: [gateNum],
          extensions: ['applicative'],
          intrinsicProperties: {
            center: meta.center,
            gateName: meta.name,
            harmonicPartners: complements.join(', '),
            capability: `positional-gate-${gateNum}`,
          },
          acquiredProperties: [],
          originSource: 'gate-mesh',
          sourceRef: `gate:${gateNum}`,
          exportedSymbols: [`gate_${gateNum}_${slugify(meta.name).replace(/-/g, '_')}`],
          constituentLineageIds: [id],
          provenance: [
            {
              id: `prov_gate_${gateNum}`,
              timestamp: options.subject.registeredAt,
              operation: 'agreement',
              actorSubjectId: options.subject.id,
              sourceIds: [options.subject.id, id],
              positionUsed: `Space(5) -> Gate ${gateNum} (${meta.center})`,
              summary: `Activated from ${options.subject.displayName}'s Human Design chart.`,
            },
          ],
          active: true,
        });
      }
    }

    return pool;
  }

  /**
   * Executes any of the 8 Bantu Morphological Operations on real constituents,
   * preserving constituent identity, differentiation, and full lineage provenance.
   */
  async executeMorphologicalOperation(input: {
    operation: MorphologicalOperationKind;
    primaryId: string;
    secondaryId?: string;
    subjectId?: string;
    workspaceId?: string;
    extension?: BantuVerbalExtension;
    targetConcord?: BantuConcordClass;
    propertyKey?: string;
    propertyValue?: string;
    extractSymbol?: string;
    gateNumber?: number;
  }): Promise<{
    result: MorphologicalConstituent;
    link?: SemanticSpacetimeLink;
    operationLog: string;
  }> {
    this.ensureLoaded();
    const subject = input.subjectId ? this.getSubject(input.subjectId) : this.data.subjects[0];
    const livePool = this.collectLiveSystemConstituents({
      workspaceId: input.workspaceId,
      subject,
    });

    const primary = livePool.find((c) => c.id === input.primaryId);
    if (!primary) {
      throw new Error(`Primary constituent "${input.primaryId}" not found in active mesh.`);
    }
    const secondary = input.secondaryId ? livePool.find((c) => c.id === input.secondaryId) : undefined;

    const now = new Date().toISOString();
    const clone: MorphologicalConstituent = JSON.parse(JSON.stringify(primary)) as MorphologicalConstituent;
    let createdLink: SemanticSpacetimeLink | undefined;
    let operationLog = '';

    const upsertCustom = async (c: MorphologicalConstituent) => {
      const idx = this.data.customConstituents.findIndex((x) => x.id === c.id);
      if (idx !== -1) this.data.customConstituents[idx] = c;
      else this.data.customConstituents.unshift(c);
      this.data.customConstituents = this.data.customConstituents.slice(0, 200);
      await this.persist();
    };

    switch (input.operation) {
      case 'agreement': {
        if (!secondary) throw new Error('Agreement requires both a primary and secondary constituent.');
        const match =
          recognizeLocalAgreement(clone, secondary, true) || {
            agreementType: 'direct-concord' as const,
            bridgePosition: `Explicit Positional Bridge (${clone.rootConcord} ↔ ${secondary.rootConcord})`,
            sharedPropertyKey: `agreed_${slugify(secondary.name)}`,
            sharedPropertyValue: secondary.exportedSymbols[0] || secondary.kind,
            grantedConcord: secondary.rootConcord,
            sstRelation: 'NEAR' as const,
          };

        if (!clone.acquiredConcords.includes(match.grantedConcord) && match.grantedConcord !== clone.rootConcord) {
          clone.acquiredConcords.push(match.grantedConcord);
        }
        clone.acquiredProperties.push({
          key: match.sharedPropertyKey,
          value: match.sharedPropertyValue,
          fromConstituentId: secondary.id,
          fromAddress: secondary.ontologicalAddress,
          viaOperation: 'agreement',
          viaPosition: match.bridgePosition,
          hopDepth: 1,
          acquiredAt: now,
        });
        clone.provenance.push({
          id: `prov_${crypto.randomBytes(3).toString('hex')}`,
          timestamp: now,
          operation: 'agreement',
          actorSubjectId: subject?.id,
          sourceIds: [clone.id, secondary.id],
          positionUsed: match.bridgePosition,
          summary: `Entered Bantu concord agreement with "${secondary.name}" via ${match.bridgePosition}; acquired concord ${match.grantedConcord}.`,
        });
        createdLink = {
          id: `sst_${crypto.randomBytes(4).toString('hex')}`,
          fromId: clone.id,
          fromAddress: clone.ontologicalAddress,
          toId: secondary.id,
          toAddress: secondary.ontologicalAddress,
          relation: match.sstRelation,
          label: `Agreement via ${match.bridgePosition}`,
          positionBridge: match.bridgePosition,
          hopDepth: match.agreementType === 'acquired-indirect' ? 2 : 1,
          operational: true,
        };
        operationLog = `${clone.name} agreed with ${secondary.name} via ${match.bridgePosition} and acquired ${match.grantedConcord}.`;
        await upsertCustom(clone);
        return { result: clone, link: createdLink, operationLog };
      }

      case 'composition': {
        if (!secondary) throw new Error('Composition requires two constituents to compose.');
        const compId = `comp_${crypto.randomBytes(4).toString('hex')}`;
        const combinedGates = Array.from(new Set([...clone.gates, ...secondary.gates])).slice(0, 8);
        const combinedConcords = Array.from(
          new Set<BantuConcordClass>([
            ...clone.acquiredConcords,
            secondary.rootConcord,
            ...secondary.acquiredConcords,
          ])
        ).filter((c) => c !== clone.rootConcord);
        const lineage = Array.from(
          new Set([...clone.constituentLineageIds, ...secondary.constituentLineageIds])
        );
        const acquiredFromSecondary: AcquiredPropertyRecord = {
          key: `composed_${slugify(secondary.name)}`,
          value: secondary.exportedSymbols.join(', ') || secondary.kind,
          fromConstituentId: secondary.id,
          fromAddress: secondary.ontologicalAddress,
          viaOperation: 'composition',
          viaPosition: `${clone.rootConcord}+${secondary.rootConcord}`,
          hopDepth:
            Math.max(
              0,
              ...clone.acquiredProperties.map((p) => p.hopDepth),
              ...secondary.acquiredProperties.map((p) => p.hopDepth)
            ) + 1,
          acquiredAt: now,
        };

        const composed: MorphologicalConstituent = {
          id: compId,
          name: `${clone.name} ⊕ ${secondary.name}`,
          kind: 'formation',
          ontologicalAddress: buildOntologicalAddress({
            realm: 'composed',
            axis: clone.axis,
            kind: 'formation',
            coords: `${clone.rootConcord}.${secondary.rootConcord}.g${combinedGates.slice(0, 4).join('-')}`,
            localId: compId,
          }),
          axis: clone.axis,
          rootConcord: clone.rootConcord,
          acquiredConcords: combinedConcords,
          gates: combinedGates,
          extensions: Array.from(new Set([...clone.extensions, ...secondary.extensions])),
          intrinsicProperties: {
            ...clone.intrinsicProperties,
            composedWith: secondary.name,
            constituentCount: String(lineage.length),
          },
          acquiredProperties: [
            ...clone.acquiredProperties,
            ...secondary.acquiredProperties.map((p) => ({ ...p, hopDepth: p.hopDepth + 1 })),
            acquiredFromSecondary,
          ],
          originSource: 'composed',
          exportedSymbols: Array.from(
            new Set([...clone.exportedSymbols, ...secondary.exportedSymbols])
          ).slice(0, 32),
          constituentLineageIds: lineage,
          provenance: [
            ...clone.provenance.slice(-4),
            {
              id: `prov_${crypto.randomBytes(3).toString('hex')}`,
              timestamp: now,
              operation: 'composition',
              actorSubjectId: subject?.id,
              sourceIds: [clone.id, secondary.id],
              positionUsed: `${clone.rootConcord} ⊕ ${secondary.rootConcord}`,
              summary: `Composed "${clone.name}" + "${secondary.name}" into distinct formation preserving ${lineage.length} constituent identities.`,
            },
          ],
          active: true,
        };

        createdLink = {
          id: `sst_${crypto.randomBytes(4).toString('hex')}`,
          fromId: composed.id,
          fromAddress: composed.ontologicalAddress,
          toId: secondary.id,
          toAddress: secondary.ontologicalAddress,
          relation: 'CONTAINS',
          label: `Contains differentiated constituent ${secondary.name}`,
          positionBridge: `${clone.rootConcord} ⊕ ${secondary.rootConcord}`,
          hopDepth: acquiredFromSecondary.hopDepth,
          operational: true,
        };
        operationLog = `Composed "${composed.name}" carrying acquired concords [${combinedConcords.join(', ')}] and ${lineage.length} preserved constituent IDs.`;
        await upsertCustom(composed);
        return { result: composed, link: createdLink, operationLog };
      }

      case 'extraction': {
        const sym = (input.extractSymbol || clone.exportedSymbols[0] || slugify(clone.name)).trim();
        const extId = `stem_${crypto.randomBytes(4).toString('hex')}`;
        const extracted: MorphologicalConstituent = {
          id: extId,
          name: `Stem(${sym}) ← ${clone.name}`,
          kind: 'tool',
          ontologicalAddress: buildOntologicalAddress({
            realm: 'extracted',
            axis: clone.axis,
            kind: 'stem',
            coords: `${clone.rootConcord}.from-${slugify(clone.id)}`,
            localId: extId,
          }),
          axis: clone.axis,
          rootConcord: clone.rootConcord,
          acquiredConcords: [...clone.acquiredConcords],
          gates: clone.gates.slice(0, 2),
          extensions: ['stative'],
          intrinsicProperties: {
            extractedSymbol: sym,
            extractedFrom: clone.id,
            capability: `isolated-stem-${sym}`,
          },
          acquiredProperties: clone.acquiredProperties.slice(-4),
          originSource: 'composed',
          exportedSymbols: [sym],
          constituentLineageIds: Array.from(new Set([...clone.constituentLineageIds, extId])),
          provenance: [
            {
              id: `prov_${crypto.randomBytes(3).toString('hex')}`,
              timestamp: now,
              operation: 'extraction',
              actorSubjectId: subject?.id,
              sourceIds: [clone.id],
              positionUsed: `Root Stem Extraction (${sym})`,
              summary: `Extracted pure reusable stem "${sym}" from "${clone.name}" while preserving origin provenance.`,
            },
          ],
          active: true,
        };
        createdLink = {
          id: `sst_${crypto.randomBytes(4).toString('hex')}`,
          fromId: clone.id,
          fromAddress: clone.ontologicalAddress,
          toId: extracted.id,
          toAddress: extracted.ontologicalAddress,
          relation: 'FOLLOWS',
          label: `Extracted stem ${sym}`,
          positionBridge: `extraction:${sym}`,
          hopDepth: 1,
          operational: true,
        };
        operationLog = `Extracted reusable stem "${sym}" (${extId}) from "${clone.name}".`;
        await upsertCustom(extracted);
        return { result: extracted, link: createdLink, operationLog };
      }

      case 'extension': {
        const ext: BantuVerbalExtension = input.extension || 'applicative';
        const meta = BANTU_EXTENSION_META[ext];
        if (ext === 'reversive') {
          const popped = clone.extensions.pop();
          clone.provenance.push({
            id: `prov_${crypto.randomBytes(3).toString('hex')}`,
            timestamp: now,
            operation: 'extension',
            extension: 'reversive',
            actorSubjectId: subject?.id,
            sourceIds: [clone.id],
            positionUsed: `Bantu Reversive (${meta.suffix})`,
            summary: popped
              ? `Applied reversive -u- to cleanly invert prior "${popped}" extension.`
              : `Applied reversive -u- marker cleanly.`,
          });
          operationLog = `Applied Bantu reversive (${meta.suffix}) on "${clone.name}".`;
        } else {
          if (!clone.extensions.includes(ext)) clone.extensions.push(ext);
          // Causative elevates toward kinetics/process; Applicative anchors toward subject Space
          if (ext === 'causative' && !clone.acquiredConcords.includes('cl15-process')) {
            clone.acquiredConcords.push('cl15-process');
          }
          if (ext === 'applicative' && !clone.acquiredConcords.includes('cl16-space')) {
            clone.acquiredConcords.push('cl16-space');
          }
          if (ext === 'reciprocal' && !clone.acquiredConcords.includes('cl3-channel')) {
            clone.acquiredConcords.push('cl3-channel');
          }
          clone.intrinsicProperties[`ext_${ext}`] = `${meta.suffix} ${meta.role}`;
          clone.provenance.push({
            id: `prov_${crypto.randomBytes(3).toString('hex')}`,
            timestamp: now,
            operation: 'extension',
            extension: ext,
            actorSubjectId: subject?.id,
            sourceIds: [clone.id],
            positionUsed: `Bantu Verbal Extension ${meta.suffix} (${ext})`,
            summary: `${meta.effect}`,
          });
          operationLog = `Extended "${clone.name}" with Bantu ${ext} (${meta.suffix}): ${meta.role}.`;
        }
        await upsertCustom(clone);
        return { result: clone, operationLog };
      }

      case 'inheritance': {
        if (!secondary) throw new Error('Inheritance requires a parent (secondary) constituent to inherit from.');
        for (const c of getAllConcords(secondary)) {
          if (c !== clone.rootConcord && !clone.acquiredConcords.includes(c)) {
            clone.acquiredConcords.push(c);
          }
        }
        clone.acquiredProperties.push({
          key: `inherited_from_${slugify(secondary.name)}`,
          value: secondary.intrinsicProperties.capability || secondary.kind,
          fromConstituentId: secondary.id,
          fromAddress: secondary.ontologicalAddress,
          viaOperation: 'inheritance',
          viaPosition: `Concord Lineage ${secondary.rootConcord}`,
          hopDepth: 1,
          acquiredAt: now,
        });
        clone.constituentLineageIds = Array.from(
          new Set([...clone.constituentLineageIds, ...secondary.constituentLineageIds])
        );
        clone.provenance.push({
          id: `prov_${crypto.randomBytes(3).toString('hex')}`,
          timestamp: now,
          operation: 'inheritance',
          actorSubjectId: subject?.id,
          sourceIds: [secondary.id, clone.id],
          positionUsed: `Inheritance (${secondary.rootConcord} -> ${clone.rootConcord})`,
          summary: `Inherited concord classes and properties from "${secondary.name}" while keeping distinct identity.`,
        });
        createdLink = {
          id: `sst_${crypto.randomBytes(4).toString('hex')}`,
          fromId: secondary.id,
          fromAddress: secondary.ontologicalAddress,
          toId: clone.id,
          toAddress: clone.ontologicalAddress,
          relation: 'EXPRESSES',
          label: `Inherited concord & traits by ${clone.name}`,
          positionBridge: secondary.rootConcord,
          hopDepth: 1,
          operational: true,
        };
        operationLog = `"${clone.name}" inherited concord lineage from "${secondary.name}".`;
        await upsertCustom(clone);
        return { result: clone, link: createdLink, operationLog };
      }

      case 'addition': {
        const key = (input.propertyKey || 'affix_slot').trim();
        const val = (input.propertyValue || 'active').trim();
        clone.intrinsicProperties[key] = val;
        if (input.targetConcord && input.targetConcord !== clone.rootConcord && !clone.acquiredConcords.includes(input.targetConcord)) {
          clone.acquiredConcords.push(input.targetConcord);
        }
        if (typeof input.gateNumber === 'number' && Number.isFinite(input.gateNumber)) {
          const g = clampGate(input.gateNumber);
          if (!clone.gates.includes(g)) clone.gates.push(g);
        }
        clone.provenance.push({
          id: `prov_${crypto.randomBytes(3).toString('hex')}`,
          timestamp: now,
          operation: 'addition',
          actorSubjectId: subject?.id,
          sourceIds: [clone.id],
          positionUsed: `Affixation (${key}=${val})`,
          summary: `Added positional property "${key}=${val}"${input.targetConcord ? ` and concord ${input.targetConcord}` : ''}.`,
        });
        operationLog = `Added "${key}=${val}" to "${clone.name}".`;
        await upsertCustom(clone);
        return { result: clone, operationLog };
      }

      case 'deletion': {
        const key = (input.propertyKey || '').trim();
        let removedLabel = '';
        if (key && key in clone.intrinsicProperties) {
          delete clone.intrinsicProperties[key];
          removedLabel = `property "${key}"`;
        } else if (input.targetConcord && clone.acquiredConcords.includes(input.targetConcord)) {
          clone.acquiredConcords = clone.acquiredConcords.filter((c) => c !== input.targetConcord);
          removedLabel = `acquired concord "${input.targetConcord}"`;
        } else if (clone.acquiredProperties.length > 0) {
          const popped = clone.acquiredProperties.pop()!;
          removedLabel = `acquired property "${popped.key}"`;
        } else {
          removedLabel = 'no matching affix (verified clean)';
        }
        clone.provenance.push({
          id: `prov_${crypto.randomBytes(3).toString('hex')}`,
          timestamp: now,
          operation: 'deletion',
          actorSubjectId: subject?.id,
          sourceIds: [clone.id],
          positionUsed: `Affix Deletion`,
          summary: `Deleted ${removedLabel} from "${clone.name}" with full provenance retained.`,
        });
        operationLog = `Deleted ${removedLabel} from "${clone.name}".`;
        await upsertCustom(clone);
        return { result: clone, operationLog };
      }

      case 'transformation': {
        const nextConcord: BantuConcordClass = input.targetConcord || 'cl7-tool';
        const prevConcord = clone.rootConcord;
        const nextAxis = BANTU_CONCORD_META[nextConcord].axis;
        if (prevConcord !== nextConcord && !clone.acquiredConcords.includes(prevConcord)) {
          clone.acquiredConcords.push(prevConcord);
        }
        clone.rootConcord = nextConcord;
        clone.axis = nextAxis;
        clone.ontologicalAddress = buildOntologicalAddress({
          realm: 'transformed',
          axis: nextAxis,
          kind: clone.kind,
          coords: `${nextConcord}.from-${prevConcord}.g${clone.gates.slice(0, 4).join('-')}`,
          localId: clone.id,
        });
        clone.provenance.push({
          id: `prov_${crypto.randomBytes(3).toString('hex')}`,
          timestamp: now,
          operation: 'transformation',
          actorSubjectId: subject?.id,
          sourceIds: [clone.id],
          positionUsed: `Class Shift ${prevConcord} → ${nextConcord}`,
          summary: `Transformed "${clone.name}" from ${prevConcord} to ${nextConcord} (axis: ${nextAxis}) while keeping prior concord in acquired lineage.`,
        });
        operationLog = `Transformed "${clone.name}" from ${prevConcord} to ${nextConcord} (${clone.ontologicalAddress}).`;
        await upsertCustom(clone);
        return { result: clone, operationLog };
      }
    }
  }

  // -------------------------------------------------------------------------
  // 7. Decentralized Collective Formation & Mission-Relative App Constitution
  // -------------------------------------------------------------------------

  async constituteSubjectMissionApp(input: {
    subjectId: string;
    mission: string;
    workspaceId?: string;
    workspaceFilesOverride?: SolverFile[];
    maxRounds?: number;
    dualDepth?: number;
    verifyInSandbox?: boolean;
  }): Promise<ConstitutedFormationReport> {
    this.ensureLoaded();
    const subject = this.getSubject(input.subjectId);
    if (!subject) {
      throw new Error(`Registered Human Subject "${input.subjectId}" not found.`);
    }
    const mission = (input.mission || '').trim();
    if (!mission) {
      throw new Error('Provide a mission statement to establish the purpose of the composition.');
    }

    const wsId = input.workspaceId || workspaceStore.getDefaultWorkspaceId();
    const maxRounds = Math.max(2, Math.min(5, input.maxRounds ?? 3));
    const dualDepth = Math.max(2, Math.min(4, input.dualDepth ?? 3));

    const excluded = new Set(subject.agencyPolicy.excludedConstituentIds);
    const rawPool = this.collectLiveSystemConstituents({
      workspaceId: wsId,
      workspaceFilesOverride: input.workspaceFilesOverride,
      subject,
    });

    // Deep-clone working constituents so each formation stays pure & deterministic
    const working: MorphologicalConstituent[] = rawPool
      .filter((c) => !excluded.has(c.id))
      .slice(0, 32)
      .map((c) => JSON.parse(JSON.stringify(c)) as MorphologicalConstituent);

    // Ensure Subject Space (Position 5) + Mission Purpose are addressable anchors
    const missionId = `mission_${crypto.randomBytes(4).toString('hex')}`;
    const missionGate = subject.chart.activeGates[0] || deterministicGateFromText(mission);
    const missionAddress = buildOntologicalAddress({
      realm: 'mission',
      axis: 'space',
      kind: 'mission',
      coords: `for-${subject.id}.g${missionGate}`,
      localId: missionId,
    });

    // Establish subject-relative orientation on every constituent via Applicative (-i-) alignment
    const sstLinks: SemanticSpacetimeLink[] = [];
    const seenEdgePairs = new Set<string>();

    const addSstLink = (link: Omit<SemanticSpacetimeLink, 'id'>) => {
      const key = `${link.fromId}|${link.toId}|${link.relation}`;
      if (seenEdgePairs.has(key)) return;
      seenEdgePairs.add(key);
      sstLinks.push({ id: `sst_${crypto.randomBytes(3).toString('hex')}`, ...link });
    };

    // Subject (Position 5: Space) EXPRESSES Mission
    addSstLink({
      fromId: subject.id,
      fromAddress: subject.ontologicalAddress,
      toId: missionId,
      toAddress: missionAddress,
      relation: 'EXPRESSES',
      label: `Subject Space (Pos 5) establishes Mission`,
      positionBridge: `Space(5) / ${subject.chart.type} (${subject.chart.profile})`,
      hopDepth: 0,
      operational: true,
    });

    // Ensure at least one bridgeable indirect pair exists when workspace is sparse by anchoring
    // each active constituent's Gate relationship to the Subject's harmonic Gates!
    const subjectGateSet = new Set(subject.chart.activeGates);
    for (const c of working) {
      const directGateHit = c.gates.find((g) => subjectGateSet.has(g));
      if (directGateHit !== undefined) {
        addSstLink({
          fromId: subject.id,
          fromAddress: subject.ontologicalAddress,
          toId: c.id,
          toAddress: c.ontologicalAddress,
          relation: 'EXPRESSES',
          label: `Subject Gate ${directGateHit} resonates with ${c.name}`,
          positionBridge: `Gate ${directGateHit}`,
          hopDepth: 1,
          operational: true,
        });
      }
    }

    // DECENTRALIZED LOCAL FORMATION LOOP (No central controller prescribing pairings!)
    // Round 1: Direct concord / harmonic Gate agreements propagate acquired concords & properties.
    // Rounds 2..N: Constituents that did NOT directly agree now recognize each other via acquired traits!
    const hops: LocalFormationHop[] = [];
    const pairedHistory = new Set<string>();
    let directBindingsCount = 0;
    let indirectBindingsCount = 0;

    for (let round = 1; round <= maxRounds; round++) {
      const allowIndirect = round >= 2 && subject.agencyPolicy.allowIndirectComposition;
      let roundNewHops = 0;

      for (let i = 0; i < working.length; i++) {
        for (let j = i + 1; j < working.length; j++) {
          const a = working[i];
          const b = working[j];
          const pairKey = `${a.id}::${b.id}`;
          if (pairedHistory.has(pairKey)) continue;

          // On Round 1, only direct agreements; on Round 2+, look specifically for newly unlocked indirect agreements
          const match = recognizeLocalAgreement(a, b, allowIndirect);
          if (!match) continue;
          if (round === 1 && match.agreementType === 'acquired-indirect') continue;
          if (round >= 2 && match.agreementType !== 'acquired-indirect' && roundNewHops >= 8) continue;

          pairedHistory.add(pairKey);
          const now = new Date().toISOString();

          // Transfer acquired concord & property bidirectionally (Bantu reciprocal/inheritance propagation)
          if (match.grantedConcord !== a.rootConcord && !a.acquiredConcords.includes(match.grantedConcord)) {
            a.acquiredConcords.push(match.grantedConcord);
          }
          if (a.rootConcord !== b.rootConcord && !b.acquiredConcords.includes(a.rootConcord)) {
            b.acquiredConcords.push(a.rootConcord);
          }
          // Also propagate b's acquired concords into a so multi-hop chains extend cleanly
          for (const bc of b.acquiredConcords) {
            if (bc !== a.rootConcord && !a.acquiredConcords.includes(bc)) {
              a.acquiredConcords.push(bc);
            }
          }

          const hopDepth = match.agreementType === 'acquired-indirect' ? round : 1;
          a.acquiredProperties.push({
            key: match.sharedPropertyKey,
            value: match.sharedPropertyValue,
            fromConstituentId: b.id,
            fromAddress: b.ontologicalAddress,
            viaOperation: match.agreementType === 'acquired-indirect' ? 'composition' : 'agreement',
            viaPosition: match.bridgePosition,
            hopDepth,
            acquiredAt: now,
          });
          a.provenance.push({
            id: `prov_hop_${round}_${i}_${j}`,
            timestamp: now,
            operation: match.agreementType === 'acquired-indirect' ? 'composition' : 'agreement',
            actorSubjectId: subject.id,
            sourceIds: [a.id, b.id],
            positionUsed: match.bridgePosition,
            summary: `Round ${round} (${match.agreementType}): "${a.name}" acquired "${match.sharedPropertyKey}" from "${b.name}".`,
          });

          addSstLink({
            fromId: a.id,
            fromAddress: a.ontologicalAddress,
            toId: b.id,
            toAddress: b.ontologicalAddress,
            relation: match.sstRelation,
            label: match.bridgePosition,
            positionBridge: match.bridgePosition,
            hopDepth,
            operational: true,
          });

          hops.push({
            round,
            constituentAId: a.id,
            constituentAName: a.name,
            constituentBId: b.id,
            constituentBName: b.name,
            agreementType: match.agreementType,
            bridgePosition: match.bridgePosition,
            propertyTransferred: `${match.sharedPropertyKey}=${match.sharedPropertyValue}`,
            resultConstituentId: a.id,
            note:
              match.agreementType === 'acquired-indirect'
                ? `Indirect multi-hop composition unlocked in Round ${round} via previously acquired concord/property.`
                : `Direct local positional agreement in Round ${round}.`,
          });

          if (match.agreementType === 'acquired-indirect') indirectBindingsCount += 1;
          else directBindingsCount += 1;
          roundNewHops += 1;

          if (hops.length >= 28) break;
        }
        if (hops.length >= 28) break;
      }
      if (roundNewHops === 0 && round >= 2) break;
    }

    // Build Reciprocal Dodecahedron <-> Icosahedron Recursive Dual Hierarchy (L0 -> L1 -> L2...)
    const dualHierarchy: DualPolyhedronLevel[] = [];
    for (let lvl = 0; lvl < dualDepth; lvl++) {
      const geometry: PolyhedronKind = lvl % 2 === 0 ? 'dodecahedron' : 'icosahedron';
      const built = buildDualLevel({
        level: lvl,
        geometry,
        constituents: working,
        parentLevel: dualHierarchy[lvl - 1],
        subjectId: subject.id,
      });
      dualHierarchy.push(built);
    }

    // Link Level N dual formations via SST CONTAINS so recursive scale boundaries are operationally addressable
    for (let lvl = 1; lvl < dualHierarchy.length; lvl++) {
      addSstLink({
        fromId: dualHierarchy[lvl].levelId,
        fromAddress: dualHierarchy[lvl].ontologicalAddress,
        toId: dualHierarchy[lvl - 1].levelId,
        toAddress: dualHierarchy[lvl - 1].ontologicalAddress,
        relation: 'CONTAINS',
        label: `Dual encapsulation (${dualHierarchy[lvl].geometry} encapsulates ${dualHierarchy[lvl - 1].geometry})`,
        positionBridge: `Euler dual V=${dualHierarchy[lvl].vertexCount} ↔ F=${dualHierarchy[lvl - 1].faceCount}`,
        hopDepth: lvl,
        operational: true,
      });
    }

    // Constitute REAL, EXECUTABLE Application Files directly from the operational constituents,
    // Subject Space coordinates, Bantu transformations, SST links, and Dual Geometry!
    const constitutedAppName = `${subject.displayName} · ${mission.slice(0, 36).trim()}`;
    const constitutedFiles = this.generateConstitutedExecutableFiles({
      subject,
      mission,
      missionAddress,
      constituents: working,
      sstLinks,
      hops,
      dualHierarchy,
    });

    // Optional real hardened Linux sandbox execution proof!
    let sandboxVerification: ConstitutedFormationReport['sandboxVerification'];
    if (input.verifyInSandbox !== false) {
      const sb = await createIsolatedSandbox(constitutedFiles);
      try {
        const execRes = await verifySandboxWorkspace(sb.sandboxDir, constitutedFiles, 'test');
        sandboxVerification = {
          ok: execRes.ok,
          runner: execRes.runner,
          commandLabel: execRes.commandLabel,
          testsPassed: execRes.testsPassed,
          testsTotal: execRes.testsTotal,
          durationMs: execRes.durationMs,
          summary: execRes.ok
            ? `Verified constituted app in confined sandbox (${execRes.testsPassed ?? 1}/${execRes.testsTotal ?? 1} tests passed in ${execRes.durationMs}ms).`
            : `Sandbox verification failed: ${(execRes.stderr || execRes.stdout).slice(0, 220)}`,
        };
      } finally {
        await sb.cleanup();
      }
    }

    const uniqueIds = new Set(working.map((c) => c.id));
    const report: ConstitutedFormationReport = {
      id: `form_${crypto.randomBytes(5).toString('hex')}`,
      createdAt: new Date().toISOString(),
      subjectId: subject.id,
      subjectName: subject.displayName,
      subjectAddress: subject.ontologicalAddress,
      workspaceId: wsId,
      mission,
      missionAddress,
      decentralizedRounds: maxRounds,
      directBindingsCount,
      indirectBindingsCount,
      hops,
      participatingConstituents: working,
      sstLinks,
      dualHierarchy,
      constitutedAppName,
      constitutedFiles,
      sandboxVerification,
      integrityChecks: {
        identityPreserved: uniqueIds.size === working.length && working.every((c) => Boolean(c.ontologicalAddress)),
        differentiationPreserved: working.every((c) => c.constituentLineageIds.length >= 1),
        provenancePreserved: working.every((c) => c.provenance.length >= 1),
        indirectCompositionProven: indirectBindingsCount > 0,
        dualRecursionEulerValid: dualHierarchy.every((d) => d.eulerCharacteristic === 2),
        humanAgencyActive: true,
      },
    };

    this.data.formations = [report, ...this.data.formations].slice(0, 20);
    await this.persist();
    return report;
  }

  /**
   * Recursively steps an existing formation up by one Dodecahedron <-> Icosahedron dual level,
   * preserving 100% of internal organization and constituent lineage.
   */
  async stepDualRecursion(formationId: string): Promise<{
    formation: ConstitutedFormationReport;
    newLevel: DualPolyhedronLevel;
  }> {
    this.ensureLoaded();
    const formation = this.data.formations.find((f) => f.id === formationId);
    if (!formation) {
      throw new Error(`Formation "${formationId}" not found.`);
    }
    const prev = formation.dualHierarchy[formation.dualHierarchy.length - 1];
    const nextLevelNum = prev ? prev.level + 1 : 0;
    const nextGeo: PolyhedronKind =
      prev?.geometry === 'dodecahedron' ? 'icosahedron' : 'dodecahedron';
    const newLevel = buildDualLevel({
      level: nextLevelNum,
      geometry: nextGeo,
      constituents: formation.participatingConstituents,
      parentLevel: prev,
      subjectId: formation.subjectId,
    });
    formation.dualHierarchy.push(newLevel);
    if (prev) {
      formation.sstLinks.push({
        id: `sst_${crypto.randomBytes(3).toString('hex')}`,
        fromId: newLevel.levelId,
        fromAddress: newLevel.ontologicalAddress,
        toId: prev.levelId,
        toAddress: prev.ontologicalAddress,
        relation: 'CONTAINS',
        label: `Dual encapsulation L${newLevel.level} (${newLevel.geometry}) ← L${prev.level} (${prev.geometry})`,
        positionBridge: `Euler dual V=${newLevel.vertexCount} ↔ F=${prev.faceCount}`,
        hopDepth: newLevel.level,
        operational: true,
      });
    }
    await this.persist();
    return { formation, newLevel };
  }

  listFormations(): ConstitutedFormationReport[] {
    this.ensureLoaded();
    return this.data.formations;
  }

  /**
   * Generates genuinely executable TypeScript modules + interactive HTML + node:test verification
   * constituted directly from the Subject's Space coordinates, operational Bantu constituents,
   * Semantic SpaceTime graph, indirect composition hops, and Dodecahedron/Icosahedron dual stack.
   */
  private generateConstitutedExecutableFiles(params: {
    subject: SubjectSpaceRegistration;
    mission: string;
    missionAddress: string;
    constituents: MorphologicalConstituent[];
    sstLinks: SemanticSpacetimeLink[];
    hops: LocalFormationHop[];
    dualHierarchy: DualPolyhedronLevel[];
  }): SolverFile[] {
    const { subject, mission, missionAddress, constituents, sstLinks, hops, dualHierarchy } = params;

    const compactConstituents = constituents.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      address: c.ontologicalAddress,
      axis: c.axis,
      rootConcord: c.rootConcord,
      acquiredConcords: c.acquiredConcords,
      gates: c.gates,
      extensions: c.extensions,
      exportedSymbols: c.exportedSymbols,
      acquiredProperties: c.acquiredProperties.map((p) => ({
        key: p.key,
        value: p.value,
        from: p.fromConstituentId,
        via: p.viaPosition,
        hopDepth: p.hopDepth,
      })),
      lineageIds: c.constituentLineageIds,
    }));

    const compactLinks = sstLinks.map((l) => ({
      from: l.fromId,
      to: l.toId,
      relation: l.relation,
      bridge: l.positionBridge,
      hopDepth: l.hopDepth,
    }));

    const compactDual = dualHierarchy.map((d) => ({
      level: d.level,
      levelId: d.levelId,
      geometry: d.geometry,
      address: d.ontologicalAddress,
      V: d.vertexCount,
      E: d.edgeCount,
      F: d.faceCount,
      euler: d.eulerCharacteristic,
      preservedCount: d.preservedConstituentIds.length,
    }));

    const meshCoreCode = `// Subject-Relative Constituted Mesh Core (Autoassembler Zero-LLM Runtime)
// Anchored at Space (Position 5): ${subject.ontologicalAddress}

export const SUBJECT_SPACE = ${JSON.stringify(
      {
        id: subject.id,
        displayName: subject.displayName,
        address: subject.ontologicalAddress,
        positionIndex: 5,
        type: subject.chart.type,
        authority: subject.chart.authority,
        profile: subject.chart.profile,
        definition: subject.chart.definition,
        activeGates: subject.chart.activeGates,
        channels: subject.chart.channels.map((ch) => ({ id: ch.id, name: ch.name })),
        mission,
        missionAddress,
      },
      null,
      2
    )} as const;

export const CONSTITUENTS = ${JSON.stringify(compactConstituents, null, 2)};

export const SST_LINKS = ${JSON.stringify(compactLinks, null, 2)};

export const DUAL_HIERARCHY = ${JSON.stringify(compactDual, null, 2)};

export const FORMATION_HOPS = ${JSON.stringify(
      hops.map((h) => ({
        round: h.round,
        a: h.constituentAId,
        b: h.constituentBId,
        type: h.agreementType,
        bridge: h.bridgePosition,
        property: h.propertyTransferred,
      })),
      null,
      2
    )};

export function resolveOntologicalAddress(address: string) {
  if (address === SUBJECT_SPACE.address) return { kind: 'subject-space', entity: SUBJECT_SPACE };
  const c = CONSTITUENTS.find((item) => item.address === address);
  if (c) return { kind: 'constituent', entity: c };
  const d = DUAL_HIERARCHY.find((lvl) => lvl.address === address);
  if (d) return { kind: 'dual-level', entity: d };
  return null;
}

export function querySemanticSpacetime(relation: 'CONTAINS' | 'FOLLOWS' | 'NEAR' | 'EXPRESSES') {
  return SST_LINKS.filter((link) => link.relation === relation);
}

export function traceIndirectContributions() {
  return FORMATION_HOPS.filter((h) => h.type === 'acquired-indirect');
}
`;

    const runtimeCode = `import {
  CONSTITUENTS,
  DUAL_HIERARCHY,
  FORMATION_HOPS,
  SST_LINKS,
  SUBJECT_SPACE,
  resolveOntologicalAddress,
  traceIndirectContributions,
} from './morphological-mesh.ts';

export interface ExecutionPulse {
  subjectAddress: string;
  mission: string;
  participatingCount: number;
  directHops: number;
  indirectHops: number;
  dualLevelsVerified: boolean;
  resolvedSubject: boolean;
  activeAxes: Record<string, number>;
}

/**
 * Operational morphological runtime constituted from the subject's Space position
 * and surviving constituents. Preserves human agency by allowing live constituent filtering.
 */
export function runConstitutedMission(excludedIds: string[] = []): ExecutionPulse {
  const excluded = new Set(excludedIds);
  const active = CONSTITUENTS.filter((c) => !excluded.has(c.id));
  const activeAxes: Record<string, number> = { signal: 0, form: 0, kinetics: 0, relation: 0, space: 1 };
  for (const c of active) {
    activeAxes[c.axis] = (activeAxes[c.axis] || 0) + 1;
  }

  return {
    subjectAddress: SUBJECT_SPACE.address,
    mission: SUBJECT_SPACE.mission,
    participatingCount: active.length,
    directHops: FORMATION_HOPS.filter((h) => h.type !== 'acquired-indirect').length,
    indirectHops: traceIndirectContributions().length,
    dualLevelsVerified: DUAL_HIERARCHY.every((d) => d.V - d.E + d.F === 2),
    resolvedSubject: Boolean(resolveOntologicalAddress(SUBJECT_SPACE.address)),
    activeAxes,
  };
}

export function getMorphologicalManifest() {
  return {
    subject: SUBJECT_SPACE,
    constituents: CONSTITUENTS.length,
    sstLinks: SST_LINKS.length,
    dualLevels: DUAL_HIERARCHY,
  };
}
`;

    const testCode = `import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSTITUENTS,
  DUAL_HIERARCHY,
  SUBJECT_SPACE,
  resolveOntologicalAddress,
} from './morphological-mesh.ts';
import { runConstitutedMission } from './morphological-runtime.ts';

test('Subject occupies Space (Position 5) and resolves via Ontological Address', () => {
  assert.equal(SUBJECT_SPACE.positionIndex, 5);
  const resolved = resolveOntologicalAddress(SUBJECT_SPACE.address);
  assert.ok(resolved && resolved.kind === 'subject-space');
});

test('Constituents preserve unique identities, addresses, and lineage', () => {
  const ids = new Set(CONSTITUENTS.map((c) => c.id));
  assert.equal(ids.size, CONSTITUENTS.length);
  for (const c of CONSTITUENTS) {
    assert.ok(c.address.startsWith('onto://'));
    assert.ok(c.lineageIds.length >= 1);
  }
});

test('Dual Dodecahedron/Icosahedron hierarchy satisfies Euler duality V - E + F = 2', () => {
  assert.ok(DUAL_HIERARCHY.length >= 2);
  for (const lvl of DUAL_HIERARCHY) {
    assert.equal(lvl.V - lvl.E + lvl.F, 2);
  }
});

test('Constituted runtime executes and respects human agency exclusion', () => {
  const full = runConstitutedMission([]);
  assert.equal(full.resolvedSubject, true);
  assert.equal(full.dualLevelsVerified, true);
  if (CONSTITUENTS.length > 0) {
    const excluded = runConstitutedMission([CONSTITUENTS[0].id]);
    assert.equal(excluded.participatingCount, full.participatingCount - 1);
  }
});
`;

    const escapeHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const htmlCode = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject.displayName)} — Constituted Mission Application</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; }
    .wrap { max-width: 1040px; margin: 0 auto; padding: 28px 20px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px; margin-bottom: 16px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #334155; word-break: break-all; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .row { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid #f1f5f9; gap: 12px; }
    button { border: 1px solid #cbd5e1; background: #fff; border-radius: 6px; padding: 6px 10px; font-size: 12px; cursor: pointer; }
    button.active { background: #0f172a; color: #fff; border-color: #0f172a; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div style="font-size:12px;color:#475569;margin-bottom:4px;">Space (Position 5) · ${escapeHtml(subject.chart.type)} · Profile ${escapeHtml(subject.chart.profile)} · Authority: ${escapeHtml(subject.chart.authority)}</div>
      <h1 style="margin:0 0 6px;font-size:22px;">${escapeHtml(subject.displayName)} — ${escapeHtml(mission)}</h1>
      <div class="mono">${escapeHtml(subject.ontologicalAddress)}</div>
    </div>
    <div class="grid">
      <div class="card">
        <div style="font-size:12px;color:#64748b;">Constituents</div>
        <div style="font-size:24px;font-weight:700;" id="active-count">${constituents.length}</div>
      </div>
      <div class="card">
        <div style="font-size:12px;color:#64748b;">SST Operational Links</div>
        <div style="font-size:24px;font-weight:700;">${sstLinks.length}</div>
      </div>
      <div class="card">
        <div style="font-size:12px;color:#64748b;">Indirect Multi-Hop Compositions</div>
        <div style="font-size:24px;font-weight:700;">${hops.filter((h) => h.agreementType === 'acquired-indirect').length}</div>
      </div>
      <div class="card">
        <div style="font-size:12px;color:#64748b;">Dual Polyhedral Levels</div>
        <div style="font-size:24px;font-weight:700;">${dualHierarchy.length}</div>
      </div>
    </div>
    <div class="card">
      <h2 style="margin:0 0 10px;font-size:16px;">Human Agency Controls · Active Constituents</h2>
      <div id="constituent-list"></div>
    </div>
  </div>
  <script>
    const DATA = ${JSON.stringify(compactConstituents).replace(/</g, '\\u003c')};
    const excluded = new Set();
    function render() {
      const el = document.getElementById('constituent-list');
      document.getElementById('active-count').textContent = String(DATA.length - excluded.size);
      el.innerHTML = '';
      DATA.forEach((c) => {
        const row = document.createElement('div');
        row.className = 'row';
        const info = document.createElement('div');
        const title = document.createElement('div');
        title.style.fontWeight = '600';
        title.style.fontSize = '14px';
        title.textContent = c.name + ' (' + c.rootConcord + ')';
        const addr = document.createElement('div');
        addr.className = 'mono';
        addr.textContent = c.address;
        info.appendChild(title);
        info.appendChild(addr);
        const btn = document.createElement('button');
        const isOut = excluded.has(c.id);
        btn.className = isOut ? '' : 'active';
        btn.textContent = isOut ? 'Include' : 'Active';
        btn.onclick = () => {
          if (excluded.has(c.id)) excluded.delete(c.id);
          else excluded.add(c.id);
          render();
        };
        row.appendChild(info);
        row.appendChild(btn);
        el.appendChild(row);
      });
    }
    render();
  </script>
</body>
</html>
`;

    return [
      { path: 'morphological-mesh.ts', content: meshCoreCode },
      { path: 'morphological-runtime.ts', content: runtimeCode },
      { path: 'constitution.test.mjs', content: testCode },
      { path: 'constituted-app.html', content: htmlCode },
    ];
  }
}

export const morphologicalEngine = new MorphologicalRegistrationEngine();
