import JSZip from 'jszip';
import type { DriveFileItem, MeshPiece, SkippedArchiveEntry } from '../types/automind';
import { createMeshPiece } from './meshAssembler';

const DEPENDENCY_SEGMENTS = [
  'node_modules/',
  '.git/',
  '.svn/',
  '__pycache__/',
  '.next/',
  '.cache/',
  'dist/',
  'build/',
  '.turbo/',
];

const SYSTEM_SEGMENTS = ['__macosx/'];
const SYSTEM_FILENAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

const TEXT_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'json',
  'jsonc',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'md',
  'markdown',
  'txt',
  'py',
  'yaml',
  'yml',
  'toml',
  'csv',
  'tsv',
  'xml',
  'svg',
  'sql',
  'sh',
  'bash',
  'zsh',
  'glsl',
  'wgsl',
  'env',
  'ini',
  'cfg',
  'conf',
  'rs',
  'go',
  'c',
  'h',
  'cpp',
  'hpp',
  'java',
  'kt',
  'swift',
  'rb',
  'php',
  'lua',
  'r',
  'wat',
  'proto',
  'graphql',
  'gql',
  'gitignore',
  'npmrc',
  'prettierrc',
  'eslintrc',
]);

export function isZipFileItem(file: { name: string; mimeType?: string }): boolean {
  const lowerName = file.name.toLowerCase();
  const lowerMime = (file.mimeType ?? '').toLowerCase();
  return (
    lowerName.endsWith('.zip') ||
    lowerMime === 'application/zip' ||
    lowerMime === 'application/x-zip-compressed' ||
    lowerMime === 'application/x-zip' ||
    lowerMime === 'multipart/x-zip'
  );
}

function guessMimeType(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'json':
    case 'jsonc':
      return 'application/json';
    case 'js':
    case 'mjs':
    case 'cjs':
    case 'jsx':
      return 'text/javascript';
    case 'ts':
    case 'tsx':
      return 'text/typescript';
    case 'html':
    case 'htm':
      return 'text/html';
    case 'css':
    case 'scss':
      return 'text/css';
    case 'md':
    case 'markdown':
      return 'text/markdown';
    case 'csv':
      return 'text/csv';
    case 'svg':
      return 'image/svg+xml';
    case 'xml':
      return 'application/xml';
    case 'py':
      return 'text/x-python';
    default:
      return 'text/plain';
  }
}

function detectSkipReason(
  entryPath: string
): { reason: SkippedArchiveEntry['reason']; detail: string } | null {
  const normalized = entryPath.replace(/\\/g, '/').toLowerCase();
  const baseName = normalized.split('/').pop() ?? '';

  for (const seg of SYSTEM_SEGMENTS) {
    if (normalized.startsWith(seg) || normalized.includes(`/${seg}`)) {
      return { reason: 'system-file', detail: 'macOS archive metadata folder' };
    }
  }
  if (!baseName || SYSTEM_FILENAMES.has(baseName)) {
    return { reason: 'system-file', detail: 'OS hidden metadata file' };
  }
  for (const seg of DEPENDENCY_SEGMENTS) {
    if (normalized.startsWith(seg) || normalized.includes(`/${seg}`)) {
      return { reason: 'dependency-folder', detail: `Build or dependency folder (${seg.replace('/', '')})` };
    }
  }
  return null;
}

function isLikelyTextBuffer(bytes: Uint8Array, ext: string): boolean {
  if (TEXT_EXTENSIONS.has(ext)) return true;
  if (bytes.length === 0) return true;
  const sampleLen = Math.min(bytes.length, 1024);
  let nonPrintable = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) return false;
    if (b < 9 || (b > 13 && b < 32)) {
      nonPrintable++;
    }
  }
  return nonPrintable / sampleLen < 0.08;
}

export interface ZipExtractionResult {
  pieces: MeshPiece[];
  skippedCount: number;
  skippedEntries: SkippedArchiveEntry[];
  truncated: boolean;
}

/**
 * Extracts all readable source, screen, config, and metadata files from a ZIP archive
 * without artificial file-count or text size caps, yielding periodically so large
 * archives never freeze the browser UI.
 */
export async function extractPiecesFromZipBuffer(
  buffer: ArrayBuffer,
  archiveName: string,
  source: 'drive' | 'local',
  archiveId: string,
  startingOrder: number
): Promise<ZipExtractionResult> {
  const zip = await JSZip.loadAsync(buffer);
  const allEntries = Object.values(zip.files).filter((entry) => !entry.dir);

  const skippedEntries: SkippedArchiveEntry[] = [];
  const candidateEntries: typeof allEntries = [];

  for (const entry of allEntries) {
    const skip = detectSkipReason(entry.name);
    if (skip) {
      skippedEntries.push({
        id: `skip_${archiveId}_${entry.name}`,
        archiveName,
        path: entry.name,
        size: 0,
        reason: skip.reason,
        detail: skip.detail,
      });
    } else {
      candidateEntries.push(entry);
    }
  }

  // Strip a single shared top-level wrapper folder (e.g., "automind-main/...")
  let commonRootPrefix = '';
  if (candidateEntries.length > 0) {
    const firstParts = candidateEntries[0].name.split('/');
    if (firstParts.length > 1) {
      const candidate = `${firstParts[0]}/`;
      if (candidateEntries.every((e) => e.name.startsWith(candidate))) {
        commonRootPrefix = candidate;
      }
    }
  }

  const pieces: MeshPiece[] = [];
  const decoder = new TextDecoder('utf-8', { fatal: false });

  for (let idx = 0; idx < candidateEntries.length; idx++) {
    const entry = candidateEntries[idx];
    const relativePath = commonRootPrefix
      ? entry.name.slice(commonRootPrefix.length)
      : entry.name;

    // Yield periodically so large archives keep the UI responsive
    if (idx > 0 && idx % 25 === 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }

    const ext = relativePath.split('.').pop()?.toLowerCase() ?? '';
    const rawBytes = await entry.async('uint8array');

    if (!isLikelyTextBuffer(rawBytes, ext)) {
      skippedEntries.push({
        id: `skip_${archiveId}_${relativePath}`,
        archiveName,
        path: relativePath,
        size: rawBytes.byteLength,
        reason: 'binary-asset',
        detail: ext ? `Binary asset (.${ext})` : 'Binary file',
      });
      continue;
    }

    const content = decoder.decode(rawBytes);
    const item: DriveFileItem = {
      id: `zip_${archiveId}_${relativePath}`,
      name: relativePath,
      mimeType: guessMimeType(relativePath),
      size: rawBytes.byteLength,
      modifiedTime: entry.date ? entry.date.toISOString() : undefined,
      source,
      matchReason: `From ${archiveName}`,
    };

    const piece = createMeshPiece(item, content, startingOrder + pieces.length);
    piece.archiveOrigin = archiveName;
    pieces.push(piece);
  }

  return {
    pieces,
    skippedCount: skippedEntries.length,
    skippedEntries,
    truncated: false,
  };
}
