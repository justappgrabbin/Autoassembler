import type { SolverFile } from '../types/automind';

export interface AssignmentPreset {
  id: string;
  name: string;
  language: string;
  shortDescription: string;
  assignment: string;
  files: SolverFile[];
}

export const ASSIGNMENT_PRESETS: AssignmentPreset[] = [
  {
    id: 'preset-task-scheduler',
    name: 'Task Scheduler & Retry Queue',
    language: 'TypeScript',
    shortDescription: 'Fix priority ordering, dependency cycle detection, and off-by-one retry limit across 6 real unit tests.',
    assignment:
      'Fix all bugs and TypeScript compilation issues in scheduler.ts so that: (1) tasks are sorted by highest priority first (descending numeric priority, with earlier id breaking ties), (2) cyclic dependencies throw a clear Error("Circular dependency detected"), (3) dependencies execute before dependent tasks, and (4) runWithRetry retries up to maxRetries times (total attempts = 1 + maxRetries). All tests in scheduler.test.ts must compile and pass.',
    files: [
      {
        path: 'scheduler.ts',
        content: `export interface ScheduledTask {
  id: string;
  priority: number;
  dependsOn?: string[];
}

export function resolveExecutionOrder(tasks: ScheduledTask[]): string[] {
  const byId = new Map<string, ScheduledTask>();
  for (const task of tasks) {
    byId.set(task.id, task);
  }

  // Bug 1: ascending priority sort instead of descending + tie-break
  const sorted = [...tasks].sort((a, b) => a.priority - b.priority);

  const visited = new Set<string>();
  const order: string[] = [];

  function visit(task: ScheduledTask) {
    if (visited.has(task.id)) return;
    // Bug 2: missing cycle detection (infinite recursion on circular deps)
    for (const depId of task.dependsOn ?? []) {
      const dep = byId.get(depId);
      if (dep) visit(dep);
    }
    visited.add(task.id);
    order.push(task.id);
  }

  for (const task of sorted) {
    visit(task);
  }

  return order;
}

export async function runWithRetry<T>(
  operation: () => Promise<T>,
  maxRetries: number
): Promise<{ value: T; attempts: number }> {
  let attempts = 0;
  let lastError: unknown;

  // Bug 3: off-by-one loop stops at maxRetries instead of allowing 1 initial + maxRetries
  while (attempts < maxRetries) {
    attempts += 1;
    try {
      const value = await operation();
      return { value, attempts };
    } catch (err) {
      lastError = err;
    }
  }

  // Bug 4: TypeScript error when throwing unknown without Error narrowing/return path
  throw lastError as string;
}
`,
      },
      {
        path: 'scheduler.test.ts',
        content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveExecutionOrder, runWithRetry } from './scheduler.ts';

test('orders independent tasks by highest priority descending with id tie-breaker', () => {
  const order = resolveExecutionOrder([
    { id: 'b-task', priority: 5 },
    { id: 'a-task', priority: 5 },
    { id: 'critical', priority: 10 },
    { id: 'low', priority: 1 },
  ]);
  assert.deepEqual(order, ['critical', 'a-task', 'b-task', 'low']);
});

test('places dependencies strictly before dependent tasks', () => {
  const order = resolveExecutionOrder([
    { id: 'deploy', priority: 10, dependsOn: ['build', 'test'] },
    { id: 'test', priority: 8, dependsOn: ['build'] },
    { id: 'build', priority: 1 },
  ]);
  assert.equal(order.indexOf('build') < order.indexOf('test'), true);
  assert.equal(order.indexOf('test') < order.indexOf('deploy'), true);
});

test('throws Circular dependency detected on cyclic graph', () => {
  assert.throws(
    () =>
      resolveExecutionOrder([
        { id: 'alpha', priority: 5, dependsOn: ['beta'] },
        { id: 'beta', priority: 5, dependsOn: ['alpha'] },
      ]),
    /Circular dependency detected/i
  );
});

test('runWithRetry succeeds on first attempt when maxRetries is 0', async () => {
  let calls = 0;
  const res = await runWithRetry(async () => {
    calls += 1;
    return 'ok';
  }, 0);
  assert.equal(res.value, 'ok');
  assert.equal(res.attempts, 1);
  assert.equal(calls, 1);
});

test('runWithRetry retries up to maxRetries times and succeeds on final attempt', async () => {
  let calls = 0;
  const res = await runWithRetry(async () => {
    calls += 1;
    if (calls < 3) throw new Error('transient');
    return 42;
  }, 2);
  assert.equal(res.value, 42);
  assert.equal(res.attempts, 3);
});

test('runWithRetry rethrows the last error after exhausting all attempts', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      runWithRetry(async () => {
        calls += 1;
        throw new Error('permanent failure');
      }, 2),
    /permanent failure/
  );
  assert.equal(calls, 3);
});
`,
      },
    ],
  },
  {
    id: 'preset-mesh-router',
    name: 'Automaton Mesh Router & Quantizer',
    language: 'TypeScript',
    shortDescription: 'Repair shortest-path mesh routing and symmetric int8 tensor quantization math across 5 unit tests.',
    assignment:
      'Fix meshRouter.ts so that: (1) findShortestRoute returns the fewest-hop path from start to goal (or null if unreachable, and [start] when start === goal), (2) quantizeSymmetricInt8 clamps values to [-127, 127], handles all-zero arrays safely without NaN/Infinity, and accurately round-trips via dequantizeSymmetricInt8 with low RMSE. All tests in meshRouter.test.ts must compile and pass.',
    files: [
      {
        path: 'meshRouter.ts',
        content: `export interface MeshLink {
  from: string;
  to: string;
}

export function findShortestRoute(
  links: MeshLink[],
  start: string,
  goal: string
): string[] | null {
  const adjacency = new Map<string, string[]>();
  for (const link of links) {
    if (!adjacency.has(link.from)) adjacency.set(link.from, []);
    adjacency.get(link.from)!.push(link.to);
  }

  // Bug 1: uses stack (DFS) instead of queue (BFS), so shortest path is not guaranteed
  const frontier: string[][] = [[start]];
  const visited = new Set<string>();

  while (frontier.length > 0) {
    const path = frontier.pop()!;
    const current = path[path.length - 1];
    if (current === goal) return path;
    if (visited.has(current)) continue;
    visited.add(current);

    for (const next of adjacency.get(current) ?? []) {
      frontier.push([...path, next]);
    }
  }

  return [];
}

export function quantizeSymmetricInt8(values: number[]): {
  scale: number;
  quantized: number[];
} {
  // Bug 2: division by zero when all values are 0, and wrong divisor (255 instead of 127)
  const maxAbs = Math.max(...values.map((v) => Math.abs(v)));
  const scale = maxAbs / 255;
  const quantized = values.map((v) => Math.round(v / scale));
  return { scale, quantized };
}

export function dequantizeSymmetricInt8(quantized: number[], scale: number): number[] {
  return quantized.map((q) => q * scale);
}
`,
      },
      {
        path: 'meshRouter.test.ts',
        content: `import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dequantizeSymmetricInt8,
  findShortestRoute,
  quantizeSymmetricInt8,
} from './meshRouter.ts';

test('finds the shortest path rather than a longer DFS path', () => {
  const links = [
    { from: 'ingress', to: 'direct' },
    { from: 'direct', to: 'output' },
    { from: 'ingress', to: 'detour-1' },
    { from: 'detour-1', to: 'detour-2' },
    { from: 'detour-2', to: 'output' },
  ];
  assert.deepEqual(findShortestRoute(links, 'ingress', 'output'), [
    'ingress',
    'direct',
    'output',
  ]);
});

test('returns null when destination is unreachable', () => {
  const links = [{ from: 'a', to: 'b' }];
  assert.equal(findShortestRoute(links, 'a', 'z'), null);
});

test('handles start === goal cleanly', () => {
  assert.deepEqual(findShortestRoute([], 'node-1', 'node-1'), ['node-1']);
});

test('quantizeSymmetricInt8 handles all-zero tensors without NaN or Infinity', () => {
  const { scale, quantized } = quantizeSymmetricInt8([0, 0, 0]);
  assert.equal(Number.isFinite(scale), true);
  assert.deepEqual(quantized, [0, 0, 0]);
});

test('quantize and dequantize stay within [-127, 127] and preserve accuracy', () => {
  const weights = [-1.0, -0.5, 0, 0.25, 0.75, 1.0];
  const { scale, quantized } = quantizeSymmetricInt8(weights);
  for (const q of quantized) {
    assert.equal(q >= -127 && q <= 127, true);
  }
  const restored = dequantizeSymmetricInt8(quantized, scale);
  weights.forEach((orig, idx) => {
    assert.equal(Math.abs(orig - restored[idx]) < 0.02, true);
  });
});
`,
      },
    ],
  },
  {
    id: 'preset-lru-cache',
    name: 'LRU Cache & Expression Parser',
    language: 'JavaScript',
    shortDescription: 'Fix LRU eviction recency refresh and operator precedence in a pure JS assignment with 5 tests.',
    assignment:
      'Fix lruAndMath.mjs so that: (1) LRUCache.get refreshes key recency so recently read keys are NOT evicted before older keys, (2) setting an existing key updates its value and recency without growing size past capacity, and (3) evaluateExpression respects multiplication/division precedence over addition/subtraction and throws Error("Division by zero") when dividing by zero. All tests in lruAndMath.test.mjs must pass.',
    files: [
      {
        path: 'lruAndMath.mjs',
        content: `export class LRUCache {
  constructor(capacity) {
    this.capacity = capacity;
    this.map = new Map();
  }

  get(key) {
    if (!this.map.has(key)) return undefined;
    // Bug 1: does not move key to most-recently-used position
    return this.map.get(key);
  }

  set(key, value) {
    if (this.map.size >= this.capacity) {
      // Bug 2: evicts even when updating an existing key
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }
    this.map.set(key, value);
  }
}

export function evaluateExpression(expr) {
  const tokens = expr.trim().split(/\s+/);
  // Bug 3: strictly left-to-right evaluation ignores * and / precedence and division by zero
  let acc = Number(tokens[0]);
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i];
    const rhs = Number(tokens[i + 1]);
    if (op === '+') acc += rhs;
    else if (op === '-') acc -= rhs;
    else if (op === '*') acc *= rhs;
    else if (op === '/') acc /= rhs;
  }
  return acc;
}
`,
      },
      {
        path: 'lruAndMath.test.mjs',
        content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { LRUCache, evaluateExpression } from './lruAndMath.mjs';

test('LRUCache refreshes recency on get before eviction', () => {
  const cache = new LRUCache(2);
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1); // 'a' is now most recently used
  cache.set('c', 3); // should evict 'b', not 'a'
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
});

test('LRUCache updates existing key without evicting another entry', () => {
  const cache = new LRUCache(2);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('a', 10);
  assert.equal(cache.get('a'), 10);
  assert.equal(cache.get('b'), 2);
});

test('evaluateExpression respects * and / precedence over + and -', () => {
  assert.equal(evaluateExpression('2 + 3 * 4'), 14);
  assert.equal(evaluateExpression('20 - 12 / 3 + 2 * 5'), 26);
});

test('evaluateExpression throws Division by zero', () => {
  assert.throws(() => evaluateExpression('10 + 4 / 0'), /Division by zero/i);
});

test('evaluateExpression handles single numeric literal', () => {
  assert.equal(evaluateExpression('42'), 42);
});
`,
      },
    ],
  },
];
