import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import type {
  AgentCredentialSummary,
  AgentScope,
  LearnedSolution,
  SharedLearnedSolution,
  SolverFile,
  WorkspaceAssignmentJob,
  WorkspaceShareEntry,
  WorkspaceSummary,
} from '../src/types/automind.ts';
import { sanitizeRelativePath } from './assignmentSandbox.ts';

export class AuthError extends Error {
  status = 401;
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

export class ForbiddenError extends Error {
  status = 403;
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends Error {
  status = 404;
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class RevisionConflictError extends Error {
  status = 409;
  workspaceId: string;
  expectedRevision: number;
  currentRevision: number;
  lastModifiedBy: string;

  constructor(
    workspaceId: string,
    expectedRevision: number,
    currentRevision: number,
    lastModifiedBy: string
  ) {
    super(
      `Revision conflict on workspace "${workspaceId}": expected revision ${expectedRevision}, but current revision is ${currentRevision} (last modified by ${lastModifiedBy}). Reload latest files and retry.`
    );
    this.name = 'RevisionConflictError';
    this.workspaceId = workspaceId;
    this.expectedRevision = expectedRevision;
    this.currentRevision = currentRevision;
    this.lastModifiedBy = lastModifiedBy;
  }
}

export class WorkspaceLimitError extends Error {
  status = 413;
  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceLimitError';
  }
}

export interface StoredWorkspace {
  id: string;
  name: string;
  ownerAgentId: string;
  sharedWith: WorkspaceShareEntry[];
  revision: number;
  files: SolverFile[];
  createdAt: string;
  updatedAt: string;
  lastModifiedBy: string;
  jobs: WorkspaceAssignmentJob[];
}

export interface StoredAgentCredential {
  id: string;
  name: string;
  scopes: AgentScope[];
  allowedWorkspaceIds: string[] | '*';
  revoked: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  tokenPrefix: string;
  tokenHash: string;
  isAdminPrincipal?: boolean;
}

export interface AuthenticatedAgent {
  id: string;
  name: string;
  scopes: AgentScope[];
  allowedWorkspaceIds: string[] | '*';
  isAdminPrincipal: boolean;
}

const DEFAULT_STUDIO_WORKSPACE_ID = 'ws_studio';
const STUDIO_ADMIN_AGENT_ID = 'agent_studio_admin';
// Unlimited by default (0 = no cap) and zero silent truncation.
// Self-hosted operators may optionally set AUTOMIND_MAX_FILE_BYTES or AUTOMIND_MAX_WORKSPACE_BYTES.
const MAX_SINGLE_FILE_BYTES = Number(process.env.AUTOMIND_MAX_FILE_BYTES || '0');
const MAX_WORKSPACE_TOTAL_BYTES = Number(process.env.AUTOMIND_MAX_WORKSPACE_BYTES || '0');
const WORKSPACE_ID_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'utf8');
  const b = Buffer.from(bHex, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function computeTotalBytes(files: SolverFile[]): number {
  let sum = 0;
  for (const f of files) {
    sum += Buffer.byteLength(f.content || '', 'utf8');
  }
  return sum;
}

function validateAndCleanFiles(files: SolverFile[]): SolverFile[] {
  const seen = new Set<string>();
  const cleaned: SolverFile[] = [];
  let totalBytes = 0;

  for (const f of files) {
    const safePath = sanitizeRelativePath(String(f.path || ''));
    const content = typeof f.content === 'string' ? f.content : '';
    const bytes = Buffer.byteLength(content, 'utf8');
    if (MAX_SINGLE_FILE_BYTES > 0 && bytes > MAX_SINGLE_FILE_BYTES) {
      throw new WorkspaceLimitError(
        `File "${safePath}" (${bytes} bytes) exceeds the configured ${MAX_SINGLE_FILE_BYTES} byte per-file limit. Refusing silent truncation.`
      );
    }
    totalBytes += bytes;
    if (MAX_WORKSPACE_TOTAL_BYTES > 0 && totalBytes > MAX_WORKSPACE_TOTAL_BYTES) {
      throw new WorkspaceLimitError(
        `Workspace payload exceeds the configured ${MAX_WORKSPACE_TOTAL_BYTES} byte total limit. Refusing silent file truncation.`
      );
    }
    if (seen.has(safePath)) {
      const idx = cleaned.findIndex((c) => c.path === safePath);
      if (idx !== -1) cleaned[idx] = { path: safePath, content, pieceId: f.pieceId };
    } else {
      seen.add(safePath);
      cleaned.push({ path: safePath, content, pieceId: f.pieceId });
    }
  }
  return cleaned;
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

export class PersistentWorkspaceStore {
  private readonly dataDir: string;
  private readonly workspacesDir: string;
  private readonly agentsFile: string;
  private readonly learnedFile: string;

  private workspaces = new Map<string, StoredWorkspace>();
  private agents = new Map<string, StoredAgentCredential>();
  private learnedSolutions: SharedLearnedSolution[] = [];
  private workspaceLocks = new Map<string, Promise<unknown>>();
  private globalWriteQueue: Promise<unknown> = Promise.resolve();

  // Studio Admin Bearer token held in memory (or configured via MCP_ADMIN_TOKEN / MCP_AUTH_TOKEN)
  private adminToken: string;

  constructor(dataDir?: string) {
    const envDataDir = (process.env.AUTOMIND_DATA_DIR || '').trim();
    this.dataDir = path.resolve(
      dataDir || envDataDir || path.join(process.cwd(), '.automind-data')
    );
    this.workspacesDir = path.join(this.dataDir, 'workspaces');
    this.agentsFile = path.join(this.dataDir, 'agents.json');
    this.learnedFile = path.join(this.dataDir, 'learned-solutions.json');

    const envToken = (process.env.MCP_ADMIN_TOKEN || process.env.MCP_AUTH_TOKEN || '').trim();
    this.adminToken =
      envToken.length >= 16 ? envToken : `am_admin_${crypto.randomBytes(24).toString('hex')}`;

    this.loadSyncOnBoot();
  }

  getDataDir(): string {
    return this.dataDir;
  }

  exportBackupSnapshot(): {
    exportedAt: string;
    version: number;
    workspaces: StoredWorkspace[];
    learnedSolutions: SharedLearnedSolution[];
    agents: AgentCredentialSummary[];
  } {
    return {
      exportedAt: new Date().toISOString(),
      version: 1,
      workspaces: Array.from(this.workspaces.values()),
      learnedSolutions: this.listVerifiedLearnedSolutions(),
      agents: this.listAgents(),
    };
  }

  private resolveWorkspaceFilePath(workspaceId: string): string {
    if (!WORKSPACE_ID_REGEX.test(workspaceId)) {
      throw new Error(`Invalid workspace ID "${workspaceId}". Use 3-64 letters, digits, _ or -.`);
    }
    const resolved = path.resolve(this.workspacesDir, `${workspaceId}.json`);
    const baseWithSep = this.workspacesDir.endsWith(path.sep)
      ? this.workspacesDir
      : `${this.workspacesDir}${path.sep}`;
    if (!resolved.startsWith(baseWithSep)) {
      throw new Error(`Blocked workspace path outside data root: ${workspaceId}`);
    }
    return resolved;
  }

  private loadSyncOnBoot(): void {
    fsSync.mkdirSync(this.workspacesDir, { recursive: true });
    this.workspaces.clear();
    this.agents.clear();
    this.learnedSolutions = [];

    // Load persisted agents
    if (fsSync.existsSync(this.agentsFile)) {
      try {
        const raw = JSON.parse(fsSync.readFileSync(this.agentsFile, 'utf8'));
        if (Array.isArray(raw)) {
          for (const item of raw as StoredAgentCredential[]) {
            if (item && typeof item.id === 'string' && typeof item.tokenHash === 'string') {
              this.agents.set(item.id, item);
            }
          }
        }
      } catch {
        // Ignore corrupt agents file and rebuild admin entry
      }
    }

    // Ensure Studio Admin principal always exists and matches current in-memory/env adminToken
    const now = new Date().toISOString();
    const existingAdmin = this.agents.get(STUDIO_ADMIN_AGENT_ID);
    this.agents.set(STUDIO_ADMIN_AGENT_ID, {
      id: STUDIO_ADMIN_AGENT_ID,
      name: 'Studio Admin',
      scopes: ['read', 'write', 'execute', 'translate', 'learn', 'admin'],
      allowedWorkspaceIds: '*',
      revoked: false,
      createdAt: existingAdmin?.createdAt || now,
      lastUsedAt: existingAdmin?.lastUsedAt || null,
      tokenPrefix: this.adminToken.slice(0, 12),
      tokenHash: sha256Hex(this.adminToken),
      isAdminPrincipal: true,
    });

    // Load persisted workspaces
    const entries = fsSync.readdirSync(this.workspacesDir);
    for (const file of entries) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(
          fsSync.readFileSync(path.join(this.workspacesDir, file), 'utf8')
        ) as StoredWorkspace;
        if (raw && typeof raw.id === 'string' && Array.isArray(raw.files)) {
          raw.jobs = Array.isArray(raw.jobs) ? raw.jobs : [];
          raw.sharedWith = Array.isArray(raw.sharedWith) ? raw.sharedWith : [];
          raw.revision = typeof raw.revision === 'number' ? raw.revision : 1;
          this.workspaces.set(raw.id, raw);
        }
      } catch {
        // Skip unreadable workspace file
      }
    }

    // Ensure default Studio workspace exists
    if (!this.workspaces.has(DEFAULT_STUDIO_WORKSPACE_ID)) {
      const studioWs: StoredWorkspace = {
        id: DEFAULT_STUDIO_WORKSPACE_ID,
        name: 'AutoMind Studio',
        ownerAgentId: STUDIO_ADMIN_AGENT_ID,
        sharedWith: [],
        revision: 1,
        files: [],
        createdAt: now,
        updatedAt: now,
        lastModifiedBy: STUDIO_ADMIN_AGENT_ID,
        jobs: [],
      };
      this.workspaces.set(studioWs.id, studioWs);
      fsSync.writeFileSync(
        this.resolveWorkspaceFilePath(studioWs.id),
        JSON.stringify(studioWs, null, 2),
        'utf8'
      );
    }

    // Load persisted shared verified learned solutions
    if (fsSync.existsSync(this.learnedFile)) {
      try {
        const raw = JSON.parse(fsSync.readFileSync(this.learnedFile, 'utf8'));
        if (Array.isArray(raw)) {
          this.learnedSolutions = (raw as SharedLearnedSolution[]).filter(
            (s) => s && s.verified === true && Boolean(s.provenance?.runId)
          );
        }
      } catch {
        this.learnedSolutions = [];
      }
    }

    // Persist normalized agents index
    fsSync.writeFileSync(
      this.agentsFile,
      JSON.stringify(Array.from(this.agents.values()), null, 2),
      'utf8'
    );
  }

  /**
   * Reloads persisted state from disk (used to verify recovery across restarts).
   */
  reloadFromDisk(): { workspaceCount: number; agentCount: number; learnedCount: number } {
    this.loadSyncOnBoot();
    return {
      workspaceCount: this.workspaces.size,
      agentCount: this.agents.size,
      learnedCount: this.learnedSolutions.length,
    };
  }

  getDefaultWorkspaceId(): string {
    return DEFAULT_STUDIO_WORKSPACE_ID;
  }

  getAdminToken(): string {
    return this.adminToken;
  }

  hasFixedEnvAdminToken(): boolean {
    const envToken = (process.env.MCP_ADMIN_TOKEN || process.env.MCP_AUTH_TOKEN || '').trim();
    return envToken.length >= 16;
  }

  async rotateAdminToken(): Promise<string> {
    this.adminToken = `am_admin_${crypto.randomBytes(24).toString('hex')}`;
    const admin = this.agents.get(STUDIO_ADMIN_AGENT_ID);
    if (admin) {
      admin.tokenPrefix = this.adminToken.slice(0, 12);
      admin.tokenHash = sha256Hex(this.adminToken);
      await this.persistAgents();
    }
    return this.adminToken;
  }

  private async persistAgents(): Promise<void> {
    const run = this.globalWriteQueue.then(() =>
      atomicWriteJson(this.agentsFile, Array.from(this.agents.values()))
    );
    this.globalWriteQueue = run.catch(() => {});
    await run;
  }

  private async persistWorkspace(ws: StoredWorkspace): Promise<void> {
    const target = this.resolveWorkspaceFilePath(ws.id);
    await atomicWriteJson(target, ws);
  }

  private async persistLearnedSolutions(): Promise<void> {
    const run = this.globalWriteQueue.then(() =>
      atomicWriteJson(this.learnedFile, this.learnedSolutions)
    );
    this.globalWriteQueue = run.catch(() => {});
    await run;
  }

  /**
   * Per-workspace async write mutex: serializes mutations on the same workspace
   * while allowing independent workspaces to execute concurrently.
   */
  async withWorkspaceLock<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.workspaceLocks.get(workspaceId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => gate);
    this.workspaceLocks.set(workspaceId, chained);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.workspaceLocks.get(workspaceId) === chained) {
        this.workspaceLocks.delete(workspaceId);
      }
    }
  }

  // ==================== AGENT CREDENTIALS & RBAC ====================

  authenticateBearer(authHeader: string | undefined): AuthenticatedAgent {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AuthError('Missing or invalid Authorization: Bearer <token> header.');
    }
    const rawToken = authHeader.slice('Bearer '.length).trim();
    if (!rawToken) {
      throw new AuthError('Empty Bearer token.');
    }
    const providedHash = sha256Hex(rawToken);
    for (const cred of this.agents.values()) {
      if (timingSafeHexEqual(providedHash, cred.tokenHash)) {
        if (cred.revoked) {
          throw new AuthError(`Credentials for agent "${cred.name}" have been revoked.`);
        }
        cred.lastUsedAt = new Date().toISOString();
        return {
          id: cred.id,
          name: cred.name,
          scopes: [...cred.scopes],
          allowedWorkspaceIds:
            cred.allowedWorkspaceIds === '*' ? '*' : [...cred.allowedWorkspaceIds],
          isAdminPrincipal: Boolean(cred.isAdminPrincipal),
        };
      }
    }
    throw new AuthError('Invalid or unknown agent Bearer token.');
  }

  assertScope(agent: AuthenticatedAgent, required: AgentScope): void {
    if (agent.scopes.includes('admin')) return;
    if (!agent.scopes.includes(required)) {
      throw new ForbiddenError(
        `Agent "${agent.name}" does not have required "${required}" permission.`
      );
    }
  }

  canAccessWorkspace(
    agent: AuthenticatedAgent,
    ws: StoredWorkspace,
    mode: 'read' | 'write' | 'execute' | 'admin'
  ): boolean {
    if (agent.scopes.includes('admin')) return true;

    const isOwner = ws.ownerAgentId === agent.id;
    if (mode === 'admin') {
      return isOwner;
    }

    const neededScope: AgentScope = mode === 'execute' ? 'execute' : mode;
    if (!agent.scopes.includes(neededScope)) return false;

    const share = ws.sharedWith.find((s) => s.agentId === agent.id);
    if (isOwner) return true;
    if (share) {
      if (mode === 'write') return share.permission === 'write';
      return true;
    }
    // Only allow access to non-owned workspaces if explicitly listed in allowedWorkspaceIds
    if (agent.allowedWorkspaceIds !== '*' && agent.allowedWorkspaceIds.includes(ws.id)) {
      return true;
    }
    return false;
  }

  assertWorkspaceAccess(
    agent: AuthenticatedAgent,
    ws: StoredWorkspace,
    mode: 'read' | 'write' | 'execute' | 'admin'
  ): void {
    if (!this.canAccessWorkspace(agent, ws, mode)) {
      throw new ForbiddenError(
        `Agent "${agent.name}" is not authorized for "${mode}" access on workspace "${ws.id}".`
      );
    }
  }

  listAgents(): AgentCredentialSummary[] {
    return Array.from(this.agents.values()).map((a) => ({
      id: a.id,
      name: a.name,
      scopes: [...a.scopes],
      allowedWorkspaceIds: a.allowedWorkspaceIds === '*' ? '*' : [...a.allowedWorkspaceIds],
      revoked: a.revoked,
      createdAt: a.createdAt,
      lastUsedAt: a.lastUsedAt,
      tokenPrefix: a.tokenPrefix,
      isAdminPrincipal: a.isAdminPrincipal,
    }));
  }

  async createAgentCredential(input: {
    name: string;
    scopes?: AgentScope[];
    allowedWorkspaceIds?: string[] | '*';
  }): Promise<{ agent: AgentCredentialSummary; token: string }> {
    const cleanName = String(input.name || '').trim().slice(0, 80);
    if (!cleanName) {
      throw new Error('Agent name is required.');
    }
    const validScopes = new Set<AgentScope>([
      'read',
      'write',
      'execute',
      'translate',
      'learn',
      'admin',
    ]);
    const requestedScopes =
      Array.isArray(input.scopes) && input.scopes.length > 0
        ? input.scopes.filter((s): s is AgentScope => validScopes.has(s))
        : (['read', 'write', 'execute', 'translate', 'learn'] as AgentScope[]);

    const allowedWorkspaceIds: string[] | '*' =
      input.allowedWorkspaceIds === '*'
        ? '*'
        : Array.isArray(input.allowedWorkspaceIds)
        ? input.allowedWorkspaceIds.filter((id) => WORKSPACE_ID_REGEX.test(id))
        : [];

    const id = `agent_${crypto.randomBytes(6).toString('hex')}`;
    const rawToken = `am_agent_${crypto.randomBytes(24).toString('hex')}`;
    const cred: StoredAgentCredential = {
      id,
      name: cleanName,
      scopes: requestedScopes,
      allowedWorkspaceIds,
      revoked: false,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      tokenPrefix: rawToken.slice(0, 14),
      tokenHash: sha256Hex(rawToken),
    };
    this.agents.set(id, cred);
    await this.persistAgents();

    return {
      agent: {
        id: cred.id,
        name: cred.name,
        scopes: [...cred.scopes],
        allowedWorkspaceIds:
          cred.allowedWorkspaceIds === '*' ? '*' : [...cred.allowedWorkspaceIds],
        revoked: false,
        createdAt: cred.createdAt,
        lastUsedAt: null,
        tokenPrefix: cred.tokenPrefix,
      },
      token: rawToken,
    };
  }

  async revokeAgentCredential(agentId: string): Promise<AgentCredentialSummary> {
    if (agentId === STUDIO_ADMIN_AGENT_ID) {
      throw new ForbiddenError('Cannot revoke the built-in Studio Admin principal. Rotate its token instead.');
    }
    const cred = this.agents.get(agentId);
    if (!cred) {
      throw new NotFoundError(`Agent "${agentId}" not found.`);
    }
    cred.revoked = true;
    await this.persistAgents();
    return {
      id: cred.id,
      name: cred.name,
      scopes: [...cred.scopes],
      allowedWorkspaceIds: cred.allowedWorkspaceIds === '*' ? '*' : [...cred.allowedWorkspaceIds],
      revoked: cred.revoked,
      createdAt: cred.createdAt,
      lastUsedAt: cred.lastUsedAt,
      tokenPrefix: cred.tokenPrefix,
    };
  }

  // ==================== WORKSPACE CRUD & CONCURRENCY ====================

  toWorkspaceSummary(ws: StoredWorkspace): WorkspaceSummary {
    return {
      id: ws.id,
      name: ws.name,
      ownerAgentId: ws.ownerAgentId,
      sharedWith: ws.sharedWith.map((s) => ({ ...s })),
      revision: ws.revision,
      fileCount: ws.files.length,
      totalBytes: computeTotalBytes(ws.files),
      createdAt: ws.createdAt,
      updatedAt: ws.updatedAt,
      lastModifiedBy: ws.lastModifiedBy,
      activeJobsCount: ws.jobs.filter((j) => j.status === 'running').length,
      recentJobCount: ws.jobs.length,
    };
  }

  listWorkspacesForAgent(agent: AuthenticatedAgent): WorkspaceSummary[] {
    const visible: WorkspaceSummary[] = [];
    for (const ws of this.workspaces.values()) {
      if (this.canAccessWorkspace(agent, ws, 'read')) {
        visible.push(this.toWorkspaceSummary(ws));
      }
    }
    visible.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return visible;
  }

  getWorkspaceForAgent(
    agent: AuthenticatedAgent,
    workspaceId: string,
    mode: 'read' | 'write' | 'execute' | 'admin' = 'read'
  ): StoredWorkspace {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) {
      throw new NotFoundError(`Workspace "${workspaceId}" does not exist.`);
    }
    this.assertWorkspaceAccess(agent, ws, mode);
    return ws;
  }

  async createWorkspace(
    agent: AuthenticatedAgent,
    input: {
      id?: string;
      name: string;
      files?: SolverFile[];
      sharedWith?: Array<{ agentId: string; permission: 'read' | 'write' }>;
    }
  ): Promise<WorkspaceSummary> {
    this.assertScope(agent, 'write');
    const cleanName = String(input.name || 'Untitled Workspace').trim().slice(0, 100);
    const id =
      input.id && WORKSPACE_ID_REGEX.test(input.id.trim())
        ? input.id.trim()
        : `ws_${crypto.randomBytes(6).toString('hex')}`;

    if (this.workspaces.has(id)) {
      throw new RevisionConflictError(id, 0, this.workspaces.get(id)!.revision, 'existing');
    }

    const cleanFiles = Array.isArray(input.files) ? validateAndCleanFiles(input.files) : [];
    const now = new Date().toISOString();
    const sharedWith: WorkspaceShareEntry[] = Array.isArray(input.sharedWith)
      ? input.sharedWith
          .filter(
            (s) =>
              s &&
              typeof s.agentId === 'string' &&
              (s.permission === 'read' || s.permission === 'write')
          )
          .map((s) => ({
            agentId: s.agentId,
            permission: s.permission,
            grantedAt: now,
          }))
      : [];

    const ws: StoredWorkspace = {
      id,
      name: cleanName || 'Untitled Workspace',
      ownerAgentId: agent.id,
      sharedWith,
      revision: 1,
      files: cleanFiles,
      createdAt: now,
      updatedAt: now,
      lastModifiedBy: agent.id,
      jobs: [],
    };

    this.workspaces.set(ws.id, ws);
    await this.persistWorkspace(ws);
    return this.toWorkspaceSummary(ws);
  }

  async shareWorkspace(
    agent: AuthenticatedAgent,
    workspaceId: string,
    targetAgentId: string,
    permission: 'read' | 'write' | 'revoke'
  ): Promise<WorkspaceSummary> {
    return this.withWorkspaceLock(workspaceId, async () => {
      const ws = this.getWorkspaceForAgent(agent, workspaceId, 'admin');
      if (!this.agents.has(targetAgentId)) {
        throw new NotFoundError(`Target agent "${targetAgentId}" does not exist.`);
      }
      ws.sharedWith = ws.sharedWith.filter((s) => s.agentId !== targetAgentId);
      if (permission !== 'revoke') {
        ws.sharedWith.push({
          agentId: targetAgentId,
          permission,
          grantedAt: new Date().toISOString(),
        });
      }
      ws.updatedAt = new Date().toISOString();
      ws.lastModifiedBy = agent.id;
      await this.persistWorkspace(ws);
      return this.toWorkspaceSummary(ws);
    });
  }

  async syncWorkspaceFiles(
    agent: AuthenticatedAgent,
    workspaceId: string,
    input: {
      name?: string;
      files: SolverFile[];
      expectedRevision?: number;
    }
  ): Promise<WorkspaceSummary> {
    return this.withWorkspaceLock(workspaceId, async () => {
      const ws = this.getWorkspaceForAgent(agent, workspaceId, 'write');
      if (
        typeof input.expectedRevision === 'number' &&
        input.expectedRevision !== ws.revision
      ) {
        throw new RevisionConflictError(
          ws.id,
          input.expectedRevision,
          ws.revision,
          ws.lastModifiedBy
        );
      }

      const cleanFiles = validateAndCleanFiles(input.files);
      if (typeof input.name === 'string' && input.name.trim()) {
        ws.name = input.name.trim().slice(0, 100);
      }
      ws.files = cleanFiles;
      ws.revision += 1;
      ws.updatedAt = new Date().toISOString();
      ws.lastModifiedBy = agent.id;
      await this.persistWorkspace(ws);
      return this.toWorkspaceSummary(ws);
    });
  }

  async writeWorkspaceFile(
    agent: AuthenticatedAgent,
    workspaceId: string,
    input: {
      path: string;
      content: string;
      expectedRevision?: number;
    }
  ): Promise<{
    workspaceId: string;
    path: string;
    bytes: number;
    revision: number;
    action: 'created' | 'modified';
  }> {
    return this.withWorkspaceLock(workspaceId, async () => {
      const ws = this.getWorkspaceForAgent(agent, workspaceId, 'write');
      if (
        typeof input.expectedRevision === 'number' &&
        input.expectedRevision !== ws.revision
      ) {
        throw new RevisionConflictError(
          ws.id,
          input.expectedRevision,
          ws.revision,
          ws.lastModifiedBy
        );
      }

      const safePath = sanitizeRelativePath(input.path);
      const content = typeof input.content === 'string' ? input.content : '';
      const bytes = Buffer.byteLength(content, 'utf8');
      if (MAX_SINGLE_FILE_BYTES > 0 && bytes > MAX_SINGLE_FILE_BYTES) {
        throw new WorkspaceLimitError(
          `File "${safePath}" exceeds the configured ${MAX_SINGLE_FILE_BYTES} byte limit.`
        );
      }

      const existingIdx = ws.files.findIndex((f) => f.path === safePath);
      const nextFiles = ws.files.map((f) => ({ ...f }));
      const action: 'created' | 'modified' = existingIdx !== -1 ? 'modified' : 'created';
      if (existingIdx !== -1) {
        nextFiles[existingIdx] = { ...nextFiles[existingIdx], content };
      } else {
        nextFiles.push({ path: safePath, content });
      }

      if (MAX_WORKSPACE_TOTAL_BYTES > 0 && computeTotalBytes(nextFiles) > MAX_WORKSPACE_TOTAL_BYTES) {
        throw new WorkspaceLimitError(
          `Workspace "${ws.id}" would exceed the configured ${MAX_WORKSPACE_TOTAL_BYTES} byte limit.`
        );
      }

      ws.files = nextFiles;
      ws.revision += 1;
      ws.updatedAt = new Date().toISOString();
      ws.lastModifiedBy = agent.id;
      await this.persistWorkspace(ws);

      return {
        workspaceId: ws.id,
        path: safePath,
        bytes,
        revision: ws.revision,
        action,
      };
    });
  }

  // ==================== ASSIGNMENT JOBS & RECEIPTS ====================

  async createAssignmentJob(
    agent: AuthenticatedAgent,
    workspaceId: string,
    assignment: string,
    mode: 'headless' | 'llm'
  ): Promise<{ job: WorkspaceAssignmentJob; snapshotFiles: SolverFile[] }> {
    return this.withWorkspaceLock(workspaceId, async () => {
      const ws = this.getWorkspaceForAgent(agent, workspaceId, 'execute');
      const job: WorkspaceAssignmentJob = {
        id: `job_${crypto.randomBytes(6).toString('hex')}`,
        workspaceId: ws.id,
        agentId: agent.id,
        agentName: agent.name,
        assignment,
        mode,
        status: 'running',
        startedAt: new Date().toISOString(),
        completedAt: null,
        baseRevision: ws.revision,
        appliedRevision: null,
        summary: 'Running in isolated sandbox...',
        diffs: [],
        finalVerification: null,
        receipt: null,
        reusedSolutionIds: [],
      };
      ws.jobs = [job, ...ws.jobs].slice(0, 50);
      await this.persistWorkspace(ws);
      return {
        job: { ...job },
        snapshotFiles: ws.files.map((f) => ({ ...f })),
      };
    });
  }

  async finalizeAssignmentJob(
    agent: AuthenticatedAgent,
    workspaceId: string,
    jobId: string,
    outcome: {
      verified: boolean;
      summary: string;
      finalFiles: SolverFile[];
      diffs: WorkspaceAssignmentJob['diffs'];
      finalVerification: WorkspaceAssignmentJob['finalVerification'];
      receipt: WorkspaceAssignmentJob['receipt'];
      reusedSolutionIds: string[];
      learnedSolution?: LearnedSolution;
      error?: string;
    }
  ): Promise<{ job: WorkspaceAssignmentJob; revision: number; conflictError?: string }> {
    let savedSharedSolution: SharedLearnedSolution | null = null;

    // Only promote verified learned solutions to shared learning!
    if (
      outcome.verified &&
      outcome.finalVerification?.ok &&
      outcome.learnedSolution &&
      outcome.receipt
    ) {
      savedSharedSolution = await this.recordVerifiedSolution(agent, workspaceId, {
        solution: outcome.learnedSolution,
        runId: outcome.receipt.runId,
        commandLabel: outcome.finalVerification.commandLabel,
        testsPassed: outcome.finalVerification.testsPassed,
        testsTotal: outcome.finalVerification.testsTotal,
      });
    }

    if (outcome.reusedSolutionIds.length > 0) {
      await this.recordVerifiedSolutionReuse(outcome.reusedSolutionIds);
    }

    return this.withWorkspaceLock(workspaceId, async () => {
      const ws = this.getWorkspaceForAgent(agent, workspaceId, 'execute');
      const jobIdx = ws.jobs.findIndex((j) => j.id === jobId);
      const job = jobIdx !== -1 ? ws.jobs[jobIdx] : null;
      if (!job) {
        throw new NotFoundError(`Assignment job "${jobId}" not found in workspace "${workspaceId}".`);
      }

      let conflictError: string | undefined;
      if (outcome.verified && outcome.diffs.length > 0) {
        if (!this.canAccessWorkspace(agent, ws, 'write')) {
          conflictError = `Agent "${agent.name}" ran verified repair but lacks write permission to commit to "${workspaceId}".`;
        } else if (ws.revision !== job.baseRevision) {
          conflictError = `Revision conflict while applying job "${jobId}": workspace advanced from rev ${job.baseRevision} to rev ${ws.revision} (modified by ${ws.lastModifiedBy}). Verified output preserved in job receipt without overwriting newer edits.`;
        } else {
          ws.files = validateAndCleanFiles(outcome.finalFiles);
          ws.revision += 1;
          ws.updatedAt = new Date().toISOString();
          ws.lastModifiedBy = agent.id;
          job.appliedRevision = ws.revision;
        }
      }

      job.status = outcome.verified && !conflictError ? 'verified' : 'failed';
      job.completedAt = new Date().toISOString();
      job.summary = conflictError || outcome.summary;
      job.diffs = outcome.diffs;
      job.finalVerification = outcome.finalVerification;
      job.receipt = outcome.receipt;
      job.reusedSolutionIds = outcome.reusedSolutionIds;
      job.learnedSolutionId = savedSharedSolution?.id;
      if (conflictError || outcome.error) {
        job.error = conflictError || outcome.error;
      }

      await this.persistWorkspace(ws);
      return { job: { ...job }, revision: ws.revision, conflictError };
    });
  }

  getWorkspaceJobs(
    agent: AuthenticatedAgent,
    workspaceId: string,
    jobId?: string
  ): WorkspaceAssignmentJob[] {
    const ws = this.getWorkspaceForAgent(agent, workspaceId, 'read');
    if (jobId) {
      const found = ws.jobs.find((j) => j.id === jobId);
      return found ? [{ ...found }] : [];
    }
    return ws.jobs.map((j) => ({ ...j }));
  }

  // ==================== SHARED VERIFIED LEARNING ====================

  listVerifiedLearnedSolutions(): SharedLearnedSolution[] {
    return this.learnedSolutions.map((s) => ({
      ...s,
      tags: [...s.tags],
      provenance: { ...s.provenance },
    }));
  }

  async recordVerifiedSolution(
    agent: AuthenticatedAgent,
    workspaceId: string,
    input: {
      solution: LearnedSolution;
      runId: string;
      commandLabel: string;
      testsPassed?: number;
      testsTotal?: number;
    }
  ): Promise<SharedLearnedSolution> {
    if (!input.runId || !input.commandLabel) {
      throw new Error('Cannot store learned solution without verification provenance.');
    }

    const entry: SharedLearnedSolution = {
      ...input.solution,
      verified: true,
      provenance: {
        workspaceId,
        agentId: agent.id,
        agentName: agent.name,
        runId: input.runId,
        verifiedAt: new Date().toISOString(),
        commandLabel: input.commandLabel,
        testsPassed: input.testsPassed,
        testsTotal: input.testsTotal,
      },
    };

    // Deduplicate by errorSignature + fixStrategy while preserving newest provenance
    const existingIdx = this.learnedSolutions.findIndex(
      (s) =>
        s.errorSignature === entry.errorSignature &&
        s.fixStrategy === entry.fixStrategy
    );
    if (existingIdx !== -1) {
      const prev = this.learnedSolutions[existingIdx];
      this.learnedSolutions[existingIdx] = {
        ...entry,
        timesReused: prev.timesReused,
      };
    } else {
      this.learnedSolutions = [entry, ...this.learnedSolutions].slice(0, 200);
    }

    await this.persistLearnedSolutions();
    return entry;
  }

  async recordVerifiedSolutionReuse(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const now = new Date().toISOString();
    let changed = false;
    for (const sol of this.learnedSolutions) {
      if (idSet.has(sol.id)) {
        sol.timesReused = (sol.timesReused || 0) + 1;
        sol.lastUsedAt = now;
        changed = true;
      }
    }
    if (changed) {
      await this.persistLearnedSolutions();
    }
  }

  getGlobalMetrics(): {
    workspaceCount: number;
    activeAgentCount: number;
    sharedLearnedCount: number;
  } {
    return {
      workspaceCount: this.workspaces.size,
      activeAgentCount: Array.from(this.agents.values()).filter((a) => !a.revoked).length,
      sharedLearnedCount: this.learnedSolutions.length,
    };
  }
}

export const workspaceStore = new PersistentWorkspaceStore();
