export type MeshLayer =
  | 'mesh-core'
  | 'automind-engine'
  | 'state-memory'
  | 'interface-ui'
  | 'config-weights';

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: number;
  parents?: string[];
  webViewLink?: string;
  source: 'drive' | 'local';
  matchReason?: string;
}

export interface MeshPiece extends DriveFileItem {
  layer: MeshLayer;
  content: string;
  contentLoaded: boolean;
  contentError?: string;
  included: boolean;
  order: number;
  extractedSymbols: string[];
  detectedLinks: string[];
  numericArraysCount: number;
  floatCount: number;
  byteSize: number;
  x: number;
  y: number;
}

export interface MeshEdge {
  id: string;
  fromId: string;
  toId: string;
  label: string;
  inferred: boolean;
}

export interface AssemblyDiagnostic {
  severity: 'info' | 'warning' | 'error';
  message: string;
  pieceName?: string;
}

export interface AssembledApp {
  appName: string;
  version: string;
  assembledAt: string;
  pieces: MeshPiece[];
  edges: MeshEdge[];
  manifestJson: string;
  standaloneHtml: string;
  totalBytes: number;
  diagnostics: AssemblyDiagnostic[];
}

export type QuantizationBitWidth = 'fp16' | 'int8' | 'int4';

export interface QuantizationOptions {
  bitWidth: QuantizationBitWidth;
  symmetric: boolean;
  stripComments: boolean;
  minifyWhitespace: boolean;
  internJsonKeys: boolean;
  pruneEmptyMetadata: boolean;
  embedDequantizerShim: boolean;
}

export interface QuantizedTensorRecord {
  id: string;
  sourceFile: string;
  path: string;
  count: number;
  min: number;
  max: number;
  scale: number;
  zeroPoint: number;
  bitWidth: QuantizationBitWidth;
  originalBytes: number;
  quantizedBytes: number;
  rmse: number;
  mae: number;
  maxAbsError: number;
  sqnrDb: number;
  sampleBefore: number[];
  sampleAfter: number[];
  packedBase64: string;
}

export interface QuantizedFileBreakdown {
  name: string;
  layer: MeshLayer;
  beforeBytes: number;
  afterBytes: number;
  savingsPercent: number;
  tensorsQuantized: number;
}

export interface QuantizationResult {
  options: QuantizationOptions;
  generatedAt: string;
  originalTotalBytes: number;
  quantizedTotalBytes: number;
  compressionRatio: number;
  spaceSavedPercent: number;
  estimatedRamBeforeKb: number;
  estimatedRamAfterKb: number;
  tensors: QuantizedTensorRecord[];
  overallRmse: number;
  overallMaxError: number;
  averageSqnrDb: number;
  keyDictionaryCount: number;
  quantizedPackageJson: string;
  quantizedHtml: string;
  fileBreakdown: QuantizedFileBreakdown[];
}

export interface PendingDriveWrite {
  title: string;
  description: string;
  fileName: string;
  mimeType: string;
  content: string;
  byteSize: number;
  artifactType: 'assembled-html' | 'assembled-manifest' | 'quantized-package' | 'quantized-html';
}
