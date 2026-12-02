import JSZip from 'jszip';
import type { DriveFileItem, MeshPiece } from '../types/automind';
import { createMeshPiece } from './meshAssembler';

const IGNORED_PATH_SEGMENTS = [
  '__macosx/',
  'node_modules/',
  '.git/',
  '.svn/',
  '__pycache__/',
  '.next/',
  '.cache/',
];

const IGNORED_FILENAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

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
]);

const MAX_FILES_PER_ZIP = 150;
const MAX_SINGLE_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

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

function shouldSkipZipEntry(entryPath: string): boolean {
  const normalized = entryPath.replace(/\\/g, '/').toLowerCase();
  for (const segment of IGNORED_PATH_SEGMENTS) {
    if (normalized.startsWith(segment) || normalized.includes(`/${segment}`)) {
      return true;
    }
  }
  const baseName = normalized.split('/').pop() ?? '';
  if (!baseName || IGNORED_FILENAMES.has(baseName)) {
    return true;
  }
  return false;
}

function isLikelyTextBuffer(bytes: Uint8Array, ext: string): boolean {
  if (TEXT_EXTENSIONS.has(ext)) return true;
  if (bytes.length === 0) return true;
  // Inspect first 1024 bytes for null bytes or high ratio of control bytes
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
  truncated: boolean;
}

/**
 * Extracts all readable Automaton Mesh / AutoMind source, config, and doc files from a ZIP archive.
 * Strips common single top-level wrapper folders so file paths remain concise and readable.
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

  // Detect if every non-ignored entry shares a single root folder (e.g. "automind-main/...")
  const validEntries = allEntries.filter((e) => !shouldSkipZipEntry(e.name));
  let commonRootPrefix = '';
  if (validEntries.length > 0) {
    const firstParts = validEntries[0].name.split('/');
    if (firstParts.length > 1) {
      const candidate = `${firstParts[0]}/`;
      if (validEntries.every((e) => e.name.startsWith(candidate))) {
        commonRootPrefix = candidate;
      }
    }
  }

  const pieces: MeshPiece[] = [];
  let skippedCount = allEntries.length - validEntries.length;
  let truncated = false;
  const decoder = new TextDecoder('utf-8', { fatal: false });

  for (const entry of validEntries) {
    if (pieces.length >= MAX_FILES_PER_ZIP) {
      truncated = true;
      skippedCount += 1;
      continue;
    }

    const relativePath = commonRootPrefix
      ? entry.name.slice(commonRootPrefix.length)
      : entry.name;
    const ext = relativePath.split('.').pop()?.toLowerCase() ?? '';

    const rawBytes = await entry.async('uint8array');

    if (rawBytes.byteLength > MAX_SINGLE_FILE_BYTES) {
      skippedCount += 1;
      continue;
    }

    if (!isLikelyTextBuffer(rawBytes, ext)) {
      skippedCount += 1;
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

    pieces.push(createMeshPiece(item, content, startingOrder + pieces.length));
  }

  return { pieces, skippedCount, truncated };
}
