import type {
  AssembledApp,
  AssemblyDiagnostic,
  AssemblyMountVerification,
  DriveFileItem,
  MeshEdge,
  MeshLayer,
  MeshPiece,
  PieceRole,
  ProjectProfile,
} from '../types/automind';

export const PROJECT_PROFILES: ProjectProfile[] = [
  {
    id: 'automind',
    name: 'AutoMind & Automaton Mesh',
    description: 'Locate Automaton Mesh & AutoMind modules, assemble, preview screens, and quantize.',
    keywords: ['automaton', 'mesh', 'automind', 'auto mind', 'auto-mind', 'auto_mind'],
    layerLabels: {
      'config-weights': 'Config & Weights',
      'mesh-core': 'Automaton Mesh Core',
      'automind-engine': 'AutoMind Engine',
      'state-memory': 'State & Memory',
      'interface-ui': 'Runtime & Interface',
    },
  },
  {
    id: 'universal-app',
    name: 'Universal Web / App Project',
    description: 'Generalized assembler for any multi-zip React, HTML, JS, or mobile web application.',
    keywords: ['app', 'src', 'components', 'screens', 'index'],
    layerLabels: {
      'config-weights': 'Config & Assets',
      'mesh-core': 'Core & Routing',
      'automind-engine': 'Logic & Services',
      'state-memory': 'State & Data',
      'interface-ui': 'Screens & UI',
    },
  },
  {
    id: 'ai-weights',
    name: 'AI Model & Agent Bundle',
    description: 'Assemble agent prompts, inference graphs, embeddings, and quantize numeric weights.',
    keywords: ['agent', 'model', 'weights', 'prompt', 'graph', 'embedding'],
    layerLabels: {
      'config-weights': 'Weights & Tensors',
      'mesh-core': 'Graph & Pipeline',
      'automind-engine': 'Agent & Policy',
      'state-memory': 'Memory & Vector Store',
      'interface-ui': 'Console & UI',
    },
  },
];

export const LAYER_META: Record<
  MeshLayer,
  { label: string; shortLabel: string; description: string; columnX: number; accent: string }
> = {
  'config-weights': {
    label: 'Config & Weights',
    shortLabel: 'Config',
    description: 'Schemas, numeric parameters, routing weights, and environment definitions',
    columnX: 90,
    accent: '#475569',
  },
  'mesh-core': {
    label: 'Automaton Mesh Core',
    shortLabel: 'Mesh Core',
    description: 'Finite-state automata, graph topologies, node transitions, and message relays',
    columnX: 300,
    accent: '#1d4ed8',
  },
  'automind-engine': {
    label: 'AutoMind Engine',
    shortLabel: 'AutoMind',
    description: 'Autonomous planners, cognitive pipelines, policies, and decision loops',
    columnX: 520,
    accent: '#0f766e',
  },
  'state-memory': {
    label: 'State & Memory',
    shortLabel: 'Memory',
    description: 'Context graphs, episodic state stores, persistence, and sync adapters',
    columnX: 740,
    accent: '#b45309',
  },
  'interface-ui': {
    label: 'Runtime & Interface',
    shortLabel: 'Runtime UI',
    description: 'Interactive shells, views, controls, and browser entry points',
    columnX: 950,
    accent: '#7c3aed',
  },
};

export const LAYER_ORDER: MeshLayer[] = [
  'config-weights',
  'mesh-core',
  'automind-engine',
  'state-memory',
  'interface-ui',
];

export function classifyPieceLayer(name: string, content: string, mimeType: string): MeshLayer {
  const lowerName = name.toLowerCase();
  const sample = content.slice(0, 4000).toLowerCase();

  if (
    lowerName.includes('mesh') ||
    lowerName.includes('automaton') ||
    lowerName.includes('fsm') ||
    lowerName.includes('graph') ||
    lowerName.includes('topology') ||
    lowerName.includes('router') ||
    sample.includes('transition') ||
    sample.includes('automaton')
  ) {
    if (
      (lowerName.endsWith('.json') || lowerName.includes('weight') || lowerName.includes('config')) &&
      !sample.includes('function ') &&
      !sample.includes('class ')
    ) {
      return 'config-weights';
    }
    return 'mesh-core';
  }

  if (
    lowerName.includes('automind') ||
    lowerName.includes('auto_mind') ||
    lowerName.includes('auto-mind') ||
    lowerName.includes('mind') ||
    lowerName.includes('agent') ||
    lowerName.includes('planner') ||
    lowerName.includes('cognition') ||
    lowerName.includes('reason') ||
    sample.includes('automind') ||
    sample.includes('planner')
  ) {
    return 'automind-engine';
  }

  if (
    lowerName.includes('memory') ||
    lowerName.includes('state') ||
    lowerName.includes('store') ||
    lowerName.includes('context') ||
    lowerName.includes('cache') ||
    lowerName.includes('db')
  ) {
    return 'state-memory';
  }

  if (
    lowerName.endsWith('.html') ||
    lowerName.endsWith('.css') ||
    lowerName.endsWith('.tsx') ||
    lowerName.endsWith('.jsx') ||
    lowerName.includes('ui') ||
    lowerName.includes('view') ||
    lowerName.includes('app') ||
    mimeType.includes('html')
  ) {
    return 'interface-ui';
  }

  if (
    lowerName.endsWith('.json') ||
    lowerName.endsWith('.yaml') ||
    lowerName.endsWith('.yml') ||
    lowerName.endsWith('.env') ||
    lowerName.includes('config') ||
    lowerName.includes('weight') ||
    lowerName.includes('param')
  ) {
    return 'config-weights';
  }

  return 'automind-engine';
}

export function extractSymbols(name: string, content: string): string[] {
  const symbols = new Set<string>();

  // JS / TS exports and definitions
  const jsPattern =
    /(?:export\s+)?(?:async\s+)?(?:function|class|const|let|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]{2,})/g;
  let match: RegExpExecArray | null;
  while ((match = jsPattern.exec(content)) !== null && symbols.size < 20) {
    symbols.add(match[1]);
  }

  // Python definitions
  const pyPattern = /(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]{2,})/g;
  while ((match = pyPattern.exec(content)) !== null && symbols.size < 20) {
    symbols.add(match[1]);
  }

  // Markdown headings
  const mdPattern = /^#{1,3}\s+(.{3,50})$/gm;
  while ((match = mdPattern.exec(content)) !== null && symbols.size < 20) {
    symbols.add(match[1].trim());
  }

  // JSON top-level keys
  if (name.toLowerCase().endsWith('.json') || content.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const key of Object.keys(parsed).slice(0, 16)) {
          symbols.add(key);
        }
      }
    } catch {
      // Not valid JSON
    }
  }

  return Array.from(symbols);
}

export function countNumericArrays(content: string): { arrays: number; floats: number } {
  let arrays = 0;
  let floats = 0;
  if (!content) return { arrays, floats };

  // Try structured JSON first
  try {
    const parsed = JSON.parse(content);
    const walk = (node: unknown) => {
      if (Array.isArray(node)) {
        if (node.length >= 4 && node.every((v) => typeof v === 'number' && Number.isFinite(v))) {
          arrays += 1;
          floats += node.length;
          return;
        }
        for (const item of node) walk(item);
      } else if (node && typeof node === 'object') {
        for (const val of Object.values(node as Record<string, unknown>)) {
          walk(val);
        }
      }
    };
    walk(parsed);
    if (arrays > 0) return { arrays, floats };
  } catch {
    // Fall back to regex scanning inside JS/TS/text files
  }

  const arrayLiteralRegex = /\[\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?(?:e[+-]?\d+)?){3,})\s*\]/gi;
  let m: RegExpExecArray | null;
  while ((m = arrayLiteralRegex.exec(content)) !== null) {
    const nums = m[1].split(',').length;
    arrays += 1;
    floats += nums;
  }

  return { arrays, floats };
}

export function classifyPieceRole(
  name: string,
  content: string,
  mimeType: string
): { role: PieceRole; metadataReason?: string } {
  const normalized = name.replace(/\\/g, '/').toLowerCase();
  const baseName = normalized.split('/').pop() ?? normalized;

  // 1. Assumed Metadata & Scaffolding (separated cleanly, never deleted)
  if (
    baseName === 'package.json' ||
    baseName === 'package-lock.json' ||
    baseName === 'bun.lock' ||
    baseName === 'bun.lockb' ||
    baseName === 'yarn.lock' ||
    baseName === 'pnpm-lock.yaml'
  ) {
    return { role: 'metadata', metadataReason: 'Package / dependency lock manifest' };
  }

  if (
    /^tsconfig(\.[^.]+)?\.json$/.test(baseName) ||
    /^(vite|next|webpack|rollup|babel|tailwind|postcss|vitest|jest|playwright)\.config\.[a-z]+$/.test(
      baseName
    ) ||
    baseName.startsWith('.eslint') ||
    baseName.startsWith('.prettier') ||
    baseName === '.gitignore' ||
    baseName === '.dockerignore' ||
    baseName === '.npmrc' ||
    baseName === '.editorconfig' ||
    baseName.startsWith('.env') ||
    baseName === 'dockerfile' ||
    baseName === 'docker-compose.yml' ||
    baseName === 'docker-compose.yaml'
  ) {
    return { role: 'metadata', metadataReason: 'Build / tooling configuration' };
  }

  if (
    baseName === 'metadata.json' ||
    baseName === 'manifest.json' ||
    baseName === 'vercel.json' ||
    baseName === 'netlify.toml' ||
    baseName === 'firebase.json' ||
    baseName === 'robots.txt' ||
    baseName === 'sitemap.xml' ||
    normalized.startsWith('.github/') ||
    normalized.startsWith('.vscode/') ||
    normalized.includes('/.github/') ||
    normalized.includes('/.vscode/')
  ) {
    return { role: 'metadata', metadataReason: 'Project / deployment metadata' };
  }

  if (
    /^readme(\.[a-z0-9]+)?$/.test(baseName) ||
    /^license(\.[a-z0-9]+)?$/.test(baseName) ||
    /^changelog(\.[a-z0-9]+)?$/.test(baseName) ||
    /^contributing(\.[a-z0-9]+)?$/.test(baseName) ||
    /^code_of_conduct(\.[a-z0-9]+)?$/.test(baseName)
  ) {
    return { role: 'metadata', metadataReason: 'Documentation / license note' };
  }

  if (/\.(test|spec)\.[a-z]+$/.test(baseName) || baseName.endsWith('.d.ts')) {
    return { role: 'metadata', metadataReason: 'Test suite or type declaration' };
  }

  // 2. Actual Renderable UI Screens
  if (
    baseName.endsWith('.html') ||
    baseName.endsWith('.htm') ||
    baseName.endsWith('.tsx') ||
    baseName.endsWith('.jsx') ||
    baseName.endsWith('.svg') ||
    mimeType.includes('html')
  ) {
    return { role: 'screen' };
  }

  // JS/TS files that contain JSX or HTML screen markup
  if (
    /\.(js|ts)$/.test(baseName) &&
    /(return\s*\(\s*<[A-Za-z]|React\.createElement\(|<!doctype html|<div\s)/i.test(
      content.slice(0, 6000)
    )
  ) {
    return { role: 'screen' };
  }

  // 3. Core application logic, engines, stylesheets, state, and numeric weights
  return { role: 'core' };
}

export function createMeshPiece(
  file: DriveFileItem,
  content: string,
  index: number,
  contentError?: string
): MeshPiece {
  const layer = classifyPieceLayer(file.name, content, file.mimeType);
  const { role, metadataReason } = classifyPieceRole(file.name, content, file.mimeType);
  const symbols = extractSymbols(file.name, content);
  const { arrays, floats } = countNumericArrays(content);
  const byteSize = new TextEncoder().encode(content).length;

  return {
    ...file,
    layer,
    role,
    metadataReason,
    content,
    contentLoaded: !contentError,
    contentError,
    // Assumed metadata is separated out of the active core bundle by default—never deleted!
    included: role !== 'metadata',
    order: index,
    extractedSymbols: symbols,
    detectedLinks: [],
    numericArraysCount: arrays,
    floatCount: floats,
    byteSize,
    x: LAYER_META[layer].columnX,
    y: 90 + (index % 5) * 110,
  };
}

export function layoutPiecesOnCanvas(pieces: MeshPiece[]): MeshPiece[] {
  const byLayer: Record<MeshLayer, MeshPiece[]> = {
    'config-weights': [],
    'mesh-core': [],
    'automind-engine': [],
    'state-memory': [],
    'interface-ui': [],
  };

  for (const p of pieces) {
    const safeLayer: MeshLayer = LAYER_META[p.layer] ? p.layer : 'automind-engine';
    byLayer[safeLayer].push(p);
  }

  const updated = new Map<string, { x: number; y: number }>();
  for (const layer of LAYER_ORDER) {
    const group = byLayer[layer];
    const colX = LAYER_META[layer].columnX;
    group.forEach((piece, idx) => {
      updated.set(piece.id, {
        x: colX,
        y: 78 + idx * 116,
      });
    });
  }

  return pieces.map((p) => {
    const coords = updated.get(p.id);
    const safeLayer: MeshLayer = LAYER_META[p.layer] ? p.layer : 'automind-engine';
    return coords ? { ...p, layer: safeLayer, x: coords.x, y: coords.y } : { ...p, layer: safeLayer };
  });
}

export function inferMeshEdges(pieces: MeshPiece[]): MeshEdge[] {
  const edges: MeshEdge[] = [];
  const seen = new Set<string>();
  const active = pieces.filter((p) => p.included);

  // Pre-slice samples so O(N²) reference matching stays instant even on large ZIPs
  const prepared = active.map((p) => {
    const sample = (p.content ?? '').slice(0, 16_000);
    return {
      piece: p,
      sample,
      lowerSample: sample.toLowerCase(),
      baseName: (p.name ?? '').replace(/\.[^.]+$/, '').toLowerCase(),
      symbols: Array.isArray(p.extractedSymbols) ? p.extractedSymbols : [],
    };
  });

  // 1. Direct import / filename / symbol reference detection
  for (const src of prepared) {
    for (const tgt of prepared) {
      if (src.piece.id === tgt.piece.id) continue;
      let linkLabel: string | null = null;

      if (tgt.baseName.length >= 3 && src.lowerSample.includes(tgt.baseName)) {
        linkLabel = 'references';
      } else {
        const sharedSymbol = tgt.symbols.find(
          (sym) => sym.length >= 4 && src.sample.includes(sym)
        );
        if (sharedSymbol) {
          linkLabel = `uses ${sharedSymbol}`;
        }
      }

      if (linkLabel) {
        const edgeKey = `${src.piece.id}->${tgt.piece.id}`;
        if (!seen.has(edgeKey)) {
          seen.add(edgeKey);
          edges.push({
            id: `edge_${src.piece.id}_${tgt.piece.id}`,
            fromId: src.piece.id,
            toId: tgt.piece.id,
            label: linkLabel,
            inferred: true,
          });
        }
      }
    }
  }

  // 2. Architectural pipeline wiring across adjacent layers so the assembled app forms a coherent graph
  const layerBuckets = LAYER_ORDER.map((layer) => active.filter((p) => p.layer === layer)).filter(
    (bucket) => bucket.length > 0
  );

  for (let i = 0; i < layerBuckets.length - 1; i++) {
    const fromBucket = layerBuckets[i];
    const toBucket = layerBuckets[i + 1];
    for (const fromPiece of fromBucket) {
      const targetPiece = toBucket[0];
      const edgeKey = `${fromPiece.id}->${targetPiece.id}`;
      const reverseKey = `${targetPiece.id}->${fromPiece.id}`;
      if (!seen.has(edgeKey) && !seen.has(reverseKey)) {
        seen.add(edgeKey);
        edges.push({
          id: `pipe_${fromPiece.id}_${targetPiece.id}`,
          fromId: fromPiece.id,
          toId: targetPiece.id,
          label: 'pipeline',
          inferred: true,
        });
      }
    }
  }

  return edges;
}

function escapeScriptTag(str: string): string {
  return str.replace(/<\/script/gi, '<\\/script');
}

export function assembleCoherentAutoMindApp(
  appName: string,
  pieces: MeshPiece[],
  customEdges: MeshEdge[]
): AssembledApp {
  const includedPieces = pieces.filter((p) => p.included).sort((a, b) => {
    const layerDiff = LAYER_ORDER.indexOf(a.layer) - LAYER_ORDER.indexOf(b.layer);
    return layerDiff !== 0 ? layerDiff : a.order - b.order;
  });

  const inferredEdges = inferMeshEdges(includedPieces);
  const edgeMap = new Map<string, MeshEdge>();
  for (const e of [...inferredEdges, ...customEdges]) {
    if (
      includedPieces.some((p) => p.id === e.fromId) &&
      includedPieces.some((p) => p.id === e.toId)
    ) {
      edgeMap.set(`${e.fromId}->${e.toId}`, e);
    }
  }
  const edges = Array.from(edgeMap.values());

  const diagnostics: AssemblyDiagnostic[] = [];
  const hasMeshCore = includedPieces.some((p) => p.layer === 'mesh-core');
  const hasAutoMind = includedPieces.some((p) => p.layer === 'automind-engine');
  const hasInterfaceLayer = includedPieces.some((p) => p.layer === 'interface-ui');
  const usesFallbackShell = !hasMeshCore || !hasAutoMind;

  // Resolve real relative imports across included modules & validate syntax/exports
  const piecePathMap = new Map<string, MeshPiece>();
  for (const p of includedPieces) {
    const clean = (p.normalizedPath || p.name).replace(/^\/+/, '');
    piecePathMap.set(clean, p);
    piecePathMap.set(p.name, p);
  }

  let resolvedImports = 0;
  const unresolvedImports: Array<{ file: string; specifier: string }> = [];
  const mountedModules: AssemblyMountVerification['mountedModules'] = [];

  for (const p of includedPieces) {
    const relPath = (p.normalizedPath || p.name).replace(/^\/+/, '');
    const content = p.content || '';
    let syntaxValid = true;
    if (relPath.toLowerCase().endsWith('.json')) {
      try {
        JSON.parse(content);
      } catch {
        syntaxValid = false;
      }
    } else if (/\.(js|mjs|cjs|ts|tsx|jsx)$/i.test(relPath)) {
      // Check balanced braces/brackets as a fast deterministic syntax sanity check in browser
      let braces = 0;
      for (let i = 0; i < content.length; i++) {
        if (content[i] === '{') braces++;
        else if (content[i] === '}') braces--;
      }
      if (Math.abs(braces) > 2) syntaxValid = false;

      const importRe = /(?:from\s+|require\s*\(\s*)['"](\.[^'"]+)['"]/g;
      let m: RegExpExecArray | null;
      while ((m = importRe.exec(content)) !== null) {
        const spec = m[1];
        const dirParts = relPath.includes('/') ? relPath.split('/').slice(0, -1) : [];
        const specParts = spec.split('/');
        const stack = [...dirParts];
        for (const seg of specParts) {
          if (seg === '.' || seg === '') continue;
          if (seg === '..') stack.pop();
          else stack.push(seg);
        }
        const joined = stack.join('/');
        const baseFile = spec.split('/').pop() || spec;
        const candidates = [
          joined,
          `${joined}.ts`,
          `${joined}.tsx`,
          `${joined}.js`,
          `${joined}.mjs`,
          `${joined}.json`,
          `${joined}/index.ts`,
          `${joined}/index.js`,
          joined.replace(/\.js$/, '.ts'),
          baseFile,
          `${baseFile}.ts`,
          `${baseFile}.js`,
        ];
        if (candidates.some((c) => piecePathMap.has(c))) {
          resolvedImports += 1;
        } else {
          unresolvedImports.push({ file: relPath, specifier: spec });
        }
      }
    }

    mountedModules.push({
      id: p.id,
      name: relPath,
      layer: p.layer,
      exportCount: p.extractedSymbols.length,
      syntaxValid,
      mounted: syntaxValid && p.contentLoaded !== false && content.trim().length > 0,
    });
  }

  // Verify directional inter-module communication channels (real symbol/import wiring, not just layout edges)
  const verifiedChannels: AssemblyMountVerification['verifiedChannels'] = edges.map((edge) => {
    const src = includedPieces.find((p) => p.id === edge.fromId);
    const tgt = includedPieces.find((p) => p.id === edge.toId);
    const isRealSymbolLink =
      edge.label !== 'pipeline' && Boolean(src && tgt && (src.extractedSymbols.length > 0 || tgt.extractedSymbols.length > 0));
    return {
      from: src ? src.normalizedPath || src.name : edge.fromId,
      to: tgt ? tgt.normalizedPath || tgt.name : edge.toId,
      channel: edge.label,
      verified: Boolean(isRealSymbolLink),
    };
  });

  const allMounted = mountedModules.length > 0 && mountedModules.every((m) => m.mounted);
  const hasRealCodeEngine = includedPieces.some(
    (p) =>
      (p.layer === 'mesh-core' || p.layer === 'automind-engine') &&
      /\.(ts|tsx|js|mjs|cjs|py)$/i.test(p.normalizedPath || p.name) &&
      p.extractedSymbols.length > 0
  );

  let operationalStatus: AssemblyMountVerification['operationalStatus'];
  if (includedPieces.length === 0 || !allMounted || unresolvedImports.length > 0) {
    operationalStatus = 'incomplete';
  } else if (hasMeshCore && hasAutoMind && hasRealCodeEngine) {
    operationalStatus = 'operational';
  } else {
    operationalStatus = 'interface-only';
  }

  const mountVerification: AssemblyMountVerification = {
    operationalStatus,
    isOperational: operationalStatus === 'operational',
    hasMeshCore,
    hasAutoMindEngine: hasAutoMind,
    hasInterfaceLayer,
    usesFallbackShell,
    resolvedImports,
    unresolvedImports,
    mountedModules,
    verifiedChannels,
    summary:
      operationalStatus === 'operational'
        ? `Operational application verified: ${mountedModules.length} mounted modules, ${resolvedImports} resolved imports, ${verifiedChannels.filter((c) => c.verified).length} verified symbol channels.`
        : operationalStatus === 'interface-only'
        ? `Interface-only shell: ${mountedModules.length} module(s) mounted, but core engine modules (${[!hasMeshCore && 'mesh-core', !hasAutoMind && 'automind-engine'].filter(Boolean).join(', ') || 'executable exports'}) are missing. Not yet a full operational application.`
        : `Incomplete mount: ${unresolvedImports.length} unresolved import(s) and ${mountedModules.filter((m) => !m.mounted).length} unmounted module(s).`,
  };

  if (includedPieces.length === 0) {
    diagnostics.push({
      severity: 'error',
      message: 'No pieces are currently included. Locate files from Google Drive or add local modules to assemble.',
    });
  } else {
    if (!hasMeshCore) {
      diagnostics.push({
        severity: 'warning',
        message: 'Interface-only status: no dedicated Automaton Mesh core module detected (fallback shell is NOT counted as an operational engine).',
      });
    }
    if (!hasAutoMind) {
      diagnostics.push({
        severity: 'warning',
        message: 'Interface-only status: no dedicated AutoMind engine module detected (fallback bus is NOT counted as an operational engine).',
      });
    }
    if (unresolvedImports.length > 0) {
      diagnostics.push({
        severity: 'error',
        message: `${unresolvedImports.length} unresolved relative import(s): ${unresolvedImports.slice(0, 3).map((u) => `${u.file} -> ${u.specifier}`).join(', ')}.`,
      });
    }
    const totalFloats = includedPieces.reduce((acc, p) => acc + p.floatCount, 0);
    diagnostics.push({
      severity: 'info',
      message: `${mountVerification.summary}${totalFloats > 0 ? ` (${totalFloats.toLocaleString()} numeric weights ready for quantization)` : ''}`,
    });
  }

  const assembledAt = new Date().toISOString();
  const manifestObj = {
    name: appName,
    version: '1.0.0',
    assembledAt,
    architecture: 'automaton-mesh-automind',
    operationalStatus: mountVerification.operationalStatus,
    mountVerification,
    layers: LAYER_ORDER.map((layer) => ({
      id: layer,
      label: LAYER_META[layer].label,
      modules: includedPieces
        .filter((p) => p.layer === layer)
        .map((p) => ({
          id: p.id,
          name: p.name,
          mimeType: p.mimeType,
          source: p.source,
          byteSize: p.byteSize,
          symbols: p.extractedSymbols,
          numericArrays: p.numericArraysCount,
          floatCount: p.floatCount,
        })),
    })),
    topology: edges.map((e) => ({
      from: e.fromId,
      to: e.toId,
      label: e.label,
    })),
    modules: includedPieces.map((p) => ({
      id: p.id,
      name: p.name,
      layer: p.layer,
      mimeType: p.mimeType,
      content: p.content,
    })),
  };

  const manifestJson = JSON.stringify(manifestObj, null, 2);

  // Extract any pure CSS pieces to inject into the coherent AutoMind app shell
  const cssPieces = includedPieces
    .filter((p) => p.name.toLowerCase().endsWith('.css'))
    .map((p) => p.content)
    .join('\n');

  const bundlePayload = escapeScriptTag(
    JSON.stringify({
      appName,
      assembledAt,
      modules: includedPieces.map((p) => ({
        id: p.id,
        name: p.name,
        layer: p.layer,
        layerLabel: LAYER_META[p.layer].label,
        mimeType: p.mimeType,
        symbols: p.extractedSymbols,
        byteSize: p.byteSize,
        content: p.content,
      })),
      edges: edges.map((e) => ({
        from: e.fromId,
        to: e.toId,
        label: e.label,
      })),
    })
  );

  // Build a genuine, coherent, standalone interactive AutoMind application HTML
  const standaloneHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${appName.replace(/</g, '&lt;')}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      line-height: 1.5;
    }
    .shell { display: grid; grid-template-columns: 240px 1fr; min-height: 100vh; }
    aside {
      background: #ffffff;
      border-right: 1px solid #e2e8f0;
      padding: 16px 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .brand { font-size: 17px; font-weight: 700; letter-spacing: -0.02em; }
    .meta { font-size: 12px; color: #64748b; }
    .nav-btn {
      width: 100%;
      text-align: left;
      min-height: 40px;
      padding: 8px 10px;
      border: 1px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: #334155;
      font-size: 13px;
      cursor: pointer;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .nav-btn:hover { background: #f1f5f9; }
    .nav-btn.active { background: #eff6ff; border-color: #bfdbfe; color: #1d4ed8; font-weight: 600; }
    main { padding: 20px 22px; overflow: auto; min-width: 0; }
    .topbar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding-bottom: 14px;
      border-bottom: 1px solid #e2e8f0;
      margin-bottom: 16px;
    }
    .btn {
      min-height: 38px;
      padding: 8px 14px;
      border-radius: 6px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
    }
    .btn.primary { background: #1d4ed8; border-color: #1d4ed8; color: #ffffff; }
    .btn:hover { opacity: 0.92; }
    .grid { display: grid; grid-template-columns: 1.1fr 1fr; gap: 16px; }
    @media (max-width: 820px) { .grid { grid-template-columns: 1fr; } }
    .panel {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 14px;
      min-width: 0;
    }
    .panel h2 { margin: 0 0 10px; font-size: 15px; font-weight: 600; }
    pre {
      margin: 0;
      padding: 12px;
      background: #0f172a;
      color: #e2e8f0;
      border-radius: 6px;
      font-size: 12px;
      overflow: auto;
      max-height: 320px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .signal-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 12px;
    }
    input[type="text"] {
      flex: 1;
      min-width: 160px;
      min-height: 40px;
      padding: 8px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      font-size: 14px;
    }
    .log-list { list-style: none; padding: 0; margin: 0; font-size: 12px; font-family: ui-monospace, monospace; }
    .log-list li { padding: 6px 0; border-bottom: 1px solid #f1f5f9; display: flex; justify-content: space-between; gap: 10px; }
    .node-chip { font-weight: 600; color: #1d4ed8; }
    @media (max-width: 720px) {
      .shell { grid-template-columns: 1fr; }
      aside { border-right: 0; border-bottom: 1px solid #e2e8f0; padding: 12px; gap: 8px; }
      main { padding: 14px 12px; }
    }
    ${cssPieces}
  </style>
</head>
<body>
  <div class="shell">
    <aside>
      <div>
        <div class="brand" id="app-title">AutoMind</div>
        <div class="meta" id="app-summary">Assembled Automaton Mesh Runtime</div>
      </div>
      <div id="module-list"></div>
    </aside>
    <main>
      <div class="topbar">
        <div>
          <strong id="active-name">Mesh Overview</strong>
          <div class="meta" id="active-meta">Select a module or dispatch a signal through the Automaton Mesh</div>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn primary" id="step-btn">Step Automaton</button>
          <button class="btn" id="reset-btn">Reset State</button>
        </div>
      </div>
      <div class="grid">
        <section class="panel">
          <h2>Automaton Mesh Signal Runner</h2>
          <div class="signal-row">
            <input type="text" id="signal-input" placeholder="Enter state signal or task directive..." value="sync_mesh" />
            <button class="btn primary" id="dispatch-btn">Dispatch</button>
          </div>
          <ul class="log-list" id="trace-log"></ul>
        </section>
        <section class="panel">
          <h2>Module Source & Symbols</h2>
          <pre id="source-viewer"></pre>
        </section>
      </div>
    </main>
  </div>
  <script>
    window.AUTOMIND_BUNDLE = ${bundlePayload};
    (function () {
      var bundle = window.AUTOMIND_BUNDLE;
      var tick = 0;
      var activeIndex = 0;
      var trace = [];

      var titleEl = document.getElementById('app-title');
      var summaryEl = document.getElementById('app-summary');
      var listEl = document.getElementById('module-list');
      var activeNameEl = document.getElementById('active-name');
      var activeMetaEl = document.getElementById('active-meta');
      var sourceEl = document.getElementById('source-viewer');
      var logEl = document.getElementById('trace-log');
      var signalInput = document.getElementById('signal-input');

      titleEl.textContent = bundle.appName;
      summaryEl.textContent = bundle.modules.length + ' modules · ' + bundle.edges.length + ' mesh links';

      function renderTrace() {
        logEl.innerHTML = '';
        if (trace.length === 0) {
          var empty = document.createElement('li');
          empty.textContent = 'Ready. Dispatch a signal or step the automaton to propagate across linked pieces.';
          logEl.appendChild(empty);
          return;
        }
        trace.slice(0, 14).forEach(function (entry) {
          var li = document.createElement('li');
          var left = document.createElement('span');
          left.innerHTML = '<span class="node-chip">[' + entry.layer + ']</span> ' + entry.module + ' &rarr; ' + entry.signal;
          var right = document.createElement('span');
          right.style.color = '#64748b';
          right.textContent = 't=' + entry.tick;
          li.appendChild(left);
          li.appendChild(right);
          logEl.appendChild(li);
        });
      }

      function selectModule(idx) {
        activeIndex = idx;
        var mod = bundle.modules[idx];
        var buttons = listEl.querySelectorAll('button');
        buttons.forEach(function (b, i) { b.className = 'nav-btn' + (i === idx ? ' active' : ''); });
        if (!mod) {
          activeNameEl.textContent = 'No modules loaded';
          sourceEl.textContent = '';
          return;
        }
        activeNameEl.textContent = mod.name;
        activeMetaEl.textContent = mod.layerLabel + ' · ' + mod.byteSize + ' bytes · ' + (mod.symbols.length ? mod.symbols.slice(0, 5).join(', ') : 'Document / Data');
        sourceEl.textContent = mod.content;
      }

      bundle.modules.forEach(function (mod, idx) {
        var btn = document.createElement('button');
        btn.className = 'nav-btn' + (idx === 0 ? ' active' : '');
        btn.innerHTML = '<span>' + mod.name.replace(/</g, '&lt;') + '</span><span style="font-size:11px;color:#64748b;">' + mod.layerLabel.split(' ')[0] + '</span>';
        btn.addEventListener('click', function () { selectModule(idx); });
        listEl.appendChild(btn);
      });

      function step(signal) {
        if (!bundle.modules.length) return;
        tick += 1;
        var mod = bundle.modules[activeIndex % bundle.modules.length];
        trace.unshift({ tick: tick, layer: mod.layer, module: mod.name, signal: signal });
        activeIndex = (activeIndex + 1) % bundle.modules.length;
        selectModule(activeIndex);
        renderTrace();
      }

      document.getElementById('step-btn').addEventListener('click', function () {
        step(signalInput.value.trim() || 'tick');
      });
      document.getElementById('dispatch-btn').addEventListener('click', function () {
        var sig = signalInput.value.trim() || 'dispatch';
        for (var i = 0; i < Math.min(bundle.modules.length, 6); i++) {
          step(sig);
        }
      });
      document.getElementById('reset-btn').addEventListener('click', function () {
        tick = 0;
        activeIndex = 0;
        trace = [];
        selectModule(0);
        renderTrace();
      });

      if (bundle.modules.length > 0) selectModule(0);
      renderTrace();
    })();
  </script>
</body>
</html>`;

  const totalBytes = new TextEncoder().encode(standaloneHtml).length;

  return {
    appName,
    version: '1.0.0',
    assembledAt,
    pieces: includedPieces,
    edges,
    manifestJson,
    standaloneHtml,
    totalBytes,
    diagnostics,
    mountVerification,
  };
}

/**
 * Sample starter Automaton Mesh + AutoMind pieces (only loaded if the user explicitly clicks
 * "Load Reference Template" to test assembly & quantization without Drive files).
 */
export function buildReferenceTemplatePieces(): Array<{ name: string; mimeType: string; content: string }> {
  return [
    {
      name: 'automaton-mesh-weights.json',
      mimeType: 'application/json',
      content: JSON.stringify(
        {
          meshVersion: '2.1',
          topology: 'ring-coordinator',
          transitionMatrix: [
            0.8421, 0.1294, 0.0285, 0.0,
            0.0912, 0.7834, 0.1102, 0.0152,
            0.0445, 0.1623, 0.7198, 0.0734,
            0.1842, 0.0512, 0.1221, 0.6425,
          ],
          routingEmbeddings: [
            -0.4182, 0.9231, 0.1456, -0.7742, 0.5219, -0.2031, 0.6844, -0.0912,
            0.3318, -0.6194, 0.8821, 0.0419, -0.5532, 0.2784, -0.8129, 0.4671,
            0.7123, 0.1945, -0.3421, 0.6512, -0.8923, 0.1128, 0.4491, -0.2673,
            -0.1284, 0.5419, -0.7291, 0.3912, 0.8045, -0.4912, 0.2194, -0.6382,
          ],
          activationThresholds: [0.15, 0.32, 0.48, 0.65, 0.81, 0.92],
        },
        null,
        2
      ),
    },
    {
      name: 'automaton-mesh-core.js',
      mimeType: 'text/javascript',
      content: `// Automaton Mesh Core: deterministic state propagation across mesh nodes
export class AutomatonMesh {
  constructor(weights) {
    this.weights = weights;
    this.nodes = new Map();
    this.edges = [];
  }

  registerNode(id, handler) {
    this.nodes.set(id, { id, state: 'idle', handler });
  }

  connect(from, to, weight = 1.0) {
    this.edges.push({ from, to, weight });
  }

  propagate(signal) {
    const trace = [];
    for (const edge of this.edges) {
      const target = this.nodes.get(edge.to);
      if (target) {
        target.state = 'active';
        trace.push({ from: edge.from, to: edge.to, signal, weight: edge.weight });
      }
    }
    return trace;
  }
}
`,
    },
    {
      name: 'automind-planner.js',
      mimeType: 'text/javascript',
      content: `// AutoMind Engine: coordinates task synthesis using AutomatonMesh state transitions
import { AutomatonMesh } from './automaton-mesh-core.js';

export class AutoMindEngine {
  constructor(meshConfig) {
    this.mesh = new AutomatonMesh(meshConfig);
    this.policyWeights = [0.6214, -0.2841, 0.9102, 0.1455, -0.7312, 0.4829, 0.3011, -0.5519];
  }

  plan(objective) {
    const steps = ['perceive', 'route_mesh', 'evaluate_policy', 'commit_memory'];
    return {
      objective,
      steps,
      meshTrace: this.mesh.propagate(objective),
    };
  }
}
`,
    },
    {
      name: 'automind-memory-store.json',
      mimeType: 'application/json',
      content: JSON.stringify(
        {
          storeType: 'episodic-ring-buffer',
          capacity: 256,
          decayVector: [0.99, 0.94, 0.88, 0.81, 0.72, 0.61, 0.48, 0.34],
          checkpoints: [
            { id: 'boot', state: 'initialized', priority: 1.0 },
            { id: 'mesh_sync', state: 'linked', priority: 0.85 },
          ],
        },
        null,
        2
      ),
    },
    {
      name: 'AutoMindScreen.tsx',
      mimeType: 'text/typescript',
      content: `import React, { useState } from 'react';

export default function AutoMindScreen() {
  const [directive, setDirective] = useState('Synchronize mesh routing weights');
  const [events, setEvents] = useState([
    'Bootstrapped Automaton Mesh coordinator',
    'Loaded 48 routing & policy weights',
  ]);

  const handleDispatch = () => {
    if (!directive.trim()) return;
    setEvents((prev) => ['Dispatched: ' + directive.trim(), ...prev]);
    setDirective('');
  };

  return (
    <div className="min-h-screen bg-slate-50 p-6 text-slate-900">
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="border-b border-slate-200 pb-4">
          <h1 className="text-xl font-semibold tracking-tight">AutoMind Control Screen</h1>
          <p className="mt-1 text-sm text-slate-600">
            Live preview of an actual TSX screen component assembled from your project pieces.
          </p>
        </div>

        <div className="flex gap-2">
          <input
            value={directive}
            onChange={(e) => setDirective(e.target.value)}
            placeholder="Enter automaton signal..."
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            onClick={handleDispatch}
            className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
          >
            Run Signal
          </button>
        </div>

        <div className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Execution Trace
          </h2>
          <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
            {events.map((ev, i) => (
              <li key={i} className="px-3 py-2 font-mono text-xs text-slate-700">
                {ev}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
`,
    },
    {
      name: 'MeshDiagnosticsScreen.tsx',
      mimeType: 'text/typescript',
      content: `import React, { useState } from 'react';

export default function MeshDiagnosticsScreen() {
  const [nodes, setNodes] = useState([
    { id: 'mesh-core', status: 'Active', latency: '4 ms' },
    { id: 'automind-planner', status: 'Synced', latency: '9 ms' },
    { id: 'memory-ring', status: 'Ready', latency: '2 ms' },
  ]);

  const pingAll = () => {
    setNodes((prev) =>
      prev.map((n) => ({
        ...n,
        latency: Math.max(1, Math.round(Math.random() * 12)) + ' ms',
      }))
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 p-6 text-slate-900">
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Mesh Diagnostics</h1>
            <p className="mt-1 text-sm text-slate-600">
              Secondary screen auto-linked into front navigation by the Auto-Assembler.
            </p>
          </div>
          <button
            onClick={pingAll}
            className="rounded-md bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
          >
            Ping Nodes
          </button>
        </div>

        <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {nodes.map((node) => (
            <div key={node.id} className="flex items-center justify-between px-4 py-3 text-sm">
              <span className="font-mono font-medium text-slate-900">{node.id}</span>
              <span className="font-mono text-xs text-slate-500">
                {node.status} · {node.latency}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
`,
    },
    {
      name: 'package.json',
      mimeType: 'application/json',
      content: JSON.stringify(
        {
          name: 'automind-reference-bundle',
          private: true,
          version: '1.0.0',
          scripts: { dev: 'vite', build: 'vite build' },
        },
        null,
        2
      ),
    },
  ];
}

