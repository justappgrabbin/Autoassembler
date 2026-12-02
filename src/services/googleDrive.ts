import type { DriveFileItem } from '../types/automind';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const FILE_FIELDS = 'files(id,name,mimeType,modifiedTime,size,parents,webViewLink),nextPageToken';

export class DriveAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthError';
  }
}

async function driveFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    throw new DriveAuthError('Your Google Drive session expired. Please sign in again.');
  }

  if (!res.ok) {
    let details = `${res.status} ${res.statusText}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) {
        details = errJson.error.message;
      }
    } catch {
      // Ignore parse failure
    }
    throw new Error(`Google Drive request failed: ${details}`);
  }

  return res;
}

function normalizeFile(raw: Record<string, unknown>, matchReason?: string): DriveFileItem {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? 'Untitled'),
    mimeType: String(raw.mimeType ?? 'application/octet-stream'),
    modifiedTime: raw.modifiedTime ? String(raw.modifiedTime) : undefined,
    size: raw.size ? Number(raw.size) : undefined,
    parents: Array.isArray(raw.parents) ? raw.parents.map(String) : undefined,
    webViewLink: raw.webViewLink ? String(raw.webViewLink) : undefined,
    source: 'drive',
    matchReason,
  };
}

/**
 * Automatically searches Google Drive for files and folders related to
 * "Automaton Mesh" and "AutoMind" (by name and full text).
 */
export async function locateAutomatonAndAutoMindFiles(
  accessToken: string
): Promise<DriveFileItem[]> {
  const nameTerms = ['automaton', 'mesh', 'automind', 'auto mind', 'auto-mind', 'auto_mind'];
  const nameClause = nameTerms.map((t) => `name contains '${t}'`).join(' or ');
  const fullTextClause = `fullText contains 'automaton mesh' or fullText contains 'automind'`;

  const q = `trashed = false and (${nameClause} or ${fullTextClause})`;
  const params = new URLSearchParams({
    q,
    fields: FILE_FIELDS,
    pageSize: '60',
    orderBy: 'modifiedTime desc',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });

  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, accessToken);
  const data = await res.json();
  const files: Record<string, unknown>[] = Array.isArray(data.files) ? data.files : [];

  return files.map((file) => {
    const lowerName = String(file.name ?? '').toLowerCase();
    let matchReason = 'Content match';
    if (lowerName.includes('automaton') && lowerName.includes('mesh')) {
      matchReason = 'Automaton Mesh match';
    } else if (lowerName.includes('automind') || lowerName.includes('auto mind') || lowerName.includes('auto-mind') || lowerName.includes('auto_mind')) {
      matchReason = 'AutoMind match';
    } else if (lowerName.includes('automaton')) {
      matchReason = 'Automaton name match';
    } else if (lowerName.includes('mesh')) {
      matchReason = 'Mesh name match';
    }
    return normalizeFile(file, matchReason);
  });
}

export interface ListDriveOptions {
  searchText?: string;
  folderId?: string;
  mimeFilter?: 'all' | 'folders' | 'archives' | 'code' | 'docs';
  pageToken?: string;
}

export async function listDriveFiles(
  accessToken: string,
  options: ListDriveOptions = {}
): Promise<{ files: DriveFileItem[]; nextPageToken?: string }> {
  const clauses: string[] = ['trashed = false'];

  if (options.folderId) {
    const safeFolderId = options.folderId.replace(/'/g, "\\'");
    clauses.push(`'${safeFolderId}' in parents`);
  }

  if (options.searchText && options.searchText.trim().length > 0) {
    const escaped = options.searchText.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    clauses.push(`(name contains '${escaped}' or fullText contains '${escaped}')`);
  }

  if (options.mimeFilter === 'folders') {
    clauses.push(`mimeType = 'application/vnd.google-apps.folder'`);
  } else if (options.mimeFilter === 'archives') {
    clauses.push(
      `(mimeType = 'application/zip' or mimeType = 'application/x-zip-compressed' or mimeType = 'application/x-zip' or name contains '.zip')`
    );
  } else if (options.mimeFilter === 'docs') {
    clauses.push(
      `(mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'text/markdown' or mimeType = 'text/plain')`
    );
  } else if (options.mimeFilter === 'code') {
    clauses.push(
      `(mimeType contains 'json' or mimeType contains 'javascript' or mimeType contains 'typescript' or mimeType contains 'html' or mimeType contains 'css' or mimeType contains 'text/' or mimeType = 'application/zip' or mimeType = 'application/x-zip-compressed' or name contains '.zip' or name contains '.ts' or name contains '.tsx' or name contains '.js' or name contains '.json' or name contains '.py')`
    );
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: FILE_FIELDS,
    pageSize: '40',
    orderBy: 'folder,modifiedTime desc',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });

  if (options.pageToken) {
    params.set('pageToken', options.pageToken);
  }

  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, accessToken);
  const data = await res.json();
  const files: Record<string, unknown>[] = Array.isArray(data.files) ? data.files : [];

  return {
    files: files.map((f) => normalizeFile(f)),
    nextPageToken: data.nextPageToken ? String(data.nextPageToken) : undefined,
  };
}

/**
 * Fetches readable text/code content for a Google Drive file.
 * Automatically handles Google Docs, Sheets, Slides, Apps Script, and standard text/code files.
 */
export async function fetchDriveFileContent(
  accessToken: string,
  file: DriveFileItem
): Promise<string> {
  const encodedId = encodeURIComponent(file.id);

  if (file.mimeType === 'application/vnd.google-apps.document') {
    const res = await driveFetch(
      `${DRIVE_API_BASE}/files/${encodedId}/export?mimeType=${encodeURIComponent('text/plain')}`,
      accessToken
    );
    return await res.text();
  }

  if (file.mimeType === 'application/vnd.google-apps.spreadsheet') {
    const res = await driveFetch(
      `${DRIVE_API_BASE}/files/${encodedId}/export?mimeType=${encodeURIComponent('text/csv')}`,
      accessToken
    );
    return await res.text();
  }

  if (file.mimeType === 'application/vnd.google-apps.presentation') {
    const res = await driveFetch(
      `${DRIVE_API_BASE}/files/${encodedId}/export?mimeType=${encodeURIComponent('text/plain')}`,
      accessToken
    );
    return await res.text();
  }

  if (file.mimeType === 'application/vnd.google-apps.script') {
    const res = await driveFetch(
      `${DRIVE_API_BASE}/files/${encodedId}/export?mimeType=${encodeURIComponent(
        'application/vnd.google-apps.script+json'
      )}`,
      accessToken
    );
    return await res.text();
  }

  if (file.mimeType === 'application/vnd.google-apps.folder') {
    const children = await listDriveFiles(accessToken, { folderId: file.id });
    return JSON.stringify(
      {
        folder: file.name,
        itemCount: children.files.length,
        children: children.files.map((c) => ({
          id: c.id,
          name: c.name,
          mimeType: c.mimeType,
          size: c.size ?? 0,
        })),
      },
      null,
      2
    );
  }

  // Standard binary/text file download
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodedId}?alt=media&supportsAllDrives=true`,
    accessToken
  );

  // Guard against very large binary blobs freezing the browser
  const contentType = res.headers.get('content-type') ?? file.mimeType;
  const isTextLike =
    contentType.startsWith('text/') ||
    contentType.includes('json') ||
    contentType.includes('javascript') ||
    contentType.includes('xml') ||
    contentType.includes('svg') ||
    /\.(ts|tsx|js|jsx|mjs|cjs|json|md|txt|html|css|py|yaml|yml|toml|csv|sql|sh|glsl|wgsl)$/i.test(
      file.name
    );

  if (!isTextLike && (file.size ?? 0) > 2_000_000) {
    return JSON.stringify(
      {
        notice: 'Binary asset referenced by metadata',
        fileName: file.name,
        mimeType: file.mimeType,
        sizeBytes: file.size ?? 0,
      },
      null,
      2
    );
  }

  return await res.text();
}

/**
 * Downloads a Google Drive file as a raw ArrayBuffer (used for extracting .zip archives).
 */
export async function fetchDriveFileArrayBuffer(
  accessToken: string,
  fileId: string
): Promise<ArrayBuffer> {
  const encodedId = encodeURIComponent(fileId);
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodedId}?alt=media&supportsAllDrives=true`,
    accessToken
  );
  return await res.arrayBuffer();
}

export interface DriveUploadParams {
  fileName: string;
  mimeType: string;
  content: string;
  description: string;
  artifactType: string;
}

/**
 * Creates a new file in the user's Google Drive using the drive.file scope.
 * Must only be called after explicit user confirmation.
 */
export async function uploadArtifactToDrive(
  accessToken: string,
  params: DriveUploadParams
): Promise<DriveFileItem> {
  const boundary = `automind_boundary_${Date.now()}`;
  const metadata = {
    name: params.fileName,
    mimeType: params.mimeType,
    description: params.description,
    appProperties: {
      createdBy: 'automind-studio',
      artifactType: params.artifactType,
    },
  };

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${params.mimeType}; charset=UTF-8`,
    '',
    params.content,
    `--${boundary}--`,
  ].join('\r\n');

  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  const created = await res.json();
  return normalizeFile(created, 'Saved by AutoMind Studio');
}

/**
 * Lists files previously created by AutoMind Studio in the user's Google Drive.
 */
export async function listSavedArtifacts(accessToken: string): Promise<DriveFileItem[]> {
  const q = `trashed = false and appProperties has { key='createdBy' and value='automind-studio' }`;
  const params = new URLSearchParams({
    q,
    fields: FILE_FIELDS,
    pageSize: '30',
    orderBy: 'modifiedTime desc',
  });

  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, accessToken);
  const data = await res.json();
  const files: Record<string, unknown>[] = Array.isArray(data.files) ? data.files : [];
  return files.map((f) => normalizeFile(f, 'Saved Artifact'));
}
