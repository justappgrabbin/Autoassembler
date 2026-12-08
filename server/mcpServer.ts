import crypto from 'node:crypto';
import type { McpServerStatus, SolverFile } from '../src/types/automind.ts';
import {
  createIsolatedSandbox,
  inspectWorkspaceFiles,
  sanitizeRelativePath,
  verifySandboxWorkspace,
} from './assignmentSandbox.ts';
import { runHeadlessAssignment } from './headlessSolver.ts';
import { runAcceptanceProofSuite } from './acceptanceSuite.ts';

const PROTOCOL_VERSION = '2024-11-05';

interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'workspace_read',
    description: 'List all currently synced AutoMind workspace files and optionally read a specific file by relative path.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Optional relative file path to read.' },
      },
    },
  },
  {
    name: 'workspace_dependencies',
    description: 'Parse imports, exports, languages, line counts, and test targets across the synced workspace.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'workspace_compile',
    description: 'Compile and typecheck the synced workspace (tsc --noEmit, node --check, JSON validation) inside an isolated sandbox.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'workspace_test',
    description: 'Execute real unit tests (tsx --test / node --test) inside an isolated sandbox and return pass/fail counts and logs.',
    inputSchema: {
      type: 'object',
      properties: {
        targetFile: { type: 'string', description: 'Optional specific test file path.' },
      },
    },
  },
  {
    name: 'workspace_execute',
    description: 'Execute a target TypeScript or JavaScript script safely inside an isolated sandbox.',
    inputSchema: {
      type: 'object',
      properties: {
        targetFile: { type: 'string', description: 'Relative path of script to run.' },
      },
    },
  },
  {
    name: 'workspace_write_file',
    description: 'Create or update a file in the synced workspace snapshot so external AI clients can edit code and re-verify.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path of file to create or update.' },
        content: { type: 'string', description: 'Complete file content.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'workspace_headless_repair',
    description: 'Run AutoMind native zero-LLM deterministic diagnosis, primitive composition, and verification loop.',
    inputSchema: {
      type: 'object',
      properties: {
        assignment: { type: 'string', description: 'Repair goal or assignment description.' },
      },
    },
  },
  {
    name: 'workspace_acceptance_suite',
    description: 'Execute the 8-test acceptance proof suite (Native coding, Learning, Generalization, Composition, Self-build, Recovery, Efficiency, Security).',
    inputSchema: { type: 'object', properties: {} },
  },
];

class AutoMindMcpHost {
  private enabled: boolean = process.env.MCP_ENABLED === 'true';
  private token: string =
    process.env.MCP_AUTH_TOKEN && process.env.MCP_AUTH_TOKEN.length >= 16
      ? process.env.MCP_AUTH_TOKEN
      : `am_mcp_${crypto.randomBytes(20).toString('hex')}`;
  private syncedAppName = 'AutoMind';
  private syncedFiles: SolverFile[] = [];
  private lastSyncedAt: string | null = null;
  private totalCalls = 0;

  getStatus(): McpServerStatus {
    return {
      enabled: this.enabled,
      endpointPath: '/api/mcp',
      protocolVersion: PROTOCOL_VERSION,
      token: this.token,
      syncedFileCount: this.syncedFiles.length,
      syncedAppName: this.syncedAppName,
      lastSyncedAt: this.lastSyncedAt,
      totalCalls: this.totalCalls,
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    };
  }

  setEnabled(enabled: boolean): McpServerStatus {
    this.enabled = Boolean(enabled);
    return this.getStatus();
  }

  rotateToken(): McpServerStatus {
    this.token = `am_mcp_${crypto.randomBytes(20).toString('hex')}`;
    return this.getStatus();
  }

  syncWorkspace(appName: string, files: SolverFile[]): McpServerStatus {
    const cleanFiles: SolverFile[] = [];
    for (const f of files.slice(0, 200)) {
      try {
        const safePath = sanitizeRelativePath(f.path);
        cleanFiles.push({
          path: safePath,
          content: typeof f.content === 'string' ? f.content : '',
          pieceId: f.pieceId,
        });
      } catch {
        // Skip invalid paths
      }
    }
    this.syncedAppName = (appName || 'AutoMind').trim();
    this.syncedFiles = cleanFiles;
    this.lastSyncedAt = new Date().toISOString();
    return this.getStatus();
  }

  getSyncedFiles(): SolverFile[] {
    return this.syncedFiles.map((f) => ({ ...f }));
  }

  verifyBearerToken(authHeader: string | undefined): boolean {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
    const provided = authHeader.slice('Bearer '.length).trim();
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(this.token, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async handleJsonRpc(payload: {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  }): Promise<Record<string, unknown>> {
    const id = payload.id ?? null;
    const method = payload.method || '';
    const params = payload.params || {};
    this.totalCalls++;

    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: 'automind-studio-mcp',
            version: '1.0.0',
          },
        },
      };
    }

    if (method === 'notifications/initialized' || method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      };
    }

    if (method === 'resources/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          resources: this.syncedFiles.map((f) => ({
            uri: `automind://workspace/${f.path}`,
            name: f.path,
            mimeType: f.path.endsWith('.json') ? 'application/json' : 'text/plain',
          })),
        },
      };
    }

    if (method === 'resources/read') {
      const uri = String(params.uri || '');
      const rel = uri.replace(/^automind:\/\/workspace\//, '');
      const found = this.syncedFiles.find((f) => f.path === rel);
      if (!found) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Resource not found: ${uri}` },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: found.path.endsWith('.json') ? 'application/json' : 'text/plain',
              text: found.content,
            },
          ],
        },
      };
    }

    if (method === 'tools/call') {
      const toolName = String(params.name || '');
      const args = (params.arguments as Record<string, unknown>) || {};
      try {
        const output = await this.executeTool(toolName, args);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: typeof output === 'string' ? output : JSON.stringify(output, null, 2),
              },
            ],
          },
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: err instanceof Error ? err.message : 'MCP tool execution failed.',
              },
            ],
          },
        };
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Unsupported MCP method: ${method}` },
    };
  }

  private async executeTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    if (toolName === 'workspace_acceptance_suite') {
      return runAcceptanceProofSuite();
    }

    if (toolName === 'workspace_read') {
      const targetPath = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : null;
      if (targetPath) {
        const safe = sanitizeRelativePath(targetPath);
        const found = this.syncedFiles.find((f) => f.path === safe);
        if (!found) throw new Error(`File "${safe}" not found in synced workspace.`);
        return found;
      }
      return {
        appName: this.syncedAppName,
        fileCount: this.syncedFiles.length,
        files: this.syncedFiles.map((f) => ({
          path: f.path,
          bytes: Buffer.byteLength(f.content, 'utf8'),
        })),
      };
    }

    if (toolName === 'workspace_write_file') {
      const safePath = sanitizeRelativePath(String(args.path || ''));
      const content = typeof args.content === 'string' ? args.content : '';
      const idx = this.syncedFiles.findIndex((f) => f.path === safePath);
      if (idx !== -1) {
        this.syncedFiles[idx] = { ...this.syncedFiles[idx], content };
      } else {
        if (this.syncedFiles.length >= 200) {
          throw new Error('Synced workspace file limit (200) reached.');
        }
        this.syncedFiles.push({ path: safePath, content });
      }
      this.lastSyncedAt = new Date().toISOString();
      return { ok: true, path: safePath, bytes: Buffer.byteLength(content, 'utf8') };
    }

    if (this.syncedFiles.length === 0) {
      throw new Error(
        'No workspace files are synced to the MCP server yet. Load files in AutoMind Studio and click Sync Workspace in Settings > MCP.'
      );
    }

    if (toolName === 'workspace_dependencies') {
      return inspectWorkspaceFiles(this.syncedFiles);
    }

    if (toolName === 'workspace_headless_repair') {
      const assignment =
        typeof args.assignment === 'string' && args.assignment.trim()
          ? args.assignment.trim()
          : 'Diagnose and repair synced workspace without LLM';
      const summary = await runHeadlessAssignment(
        { assignment, files: this.syncedFiles },
        () => {}
      );
      if (summary.verified) {
        this.syncedFiles = summary.finalFiles;
        this.lastSyncedAt = new Date().toISOString();
      }
      return {
        verified: summary.verified,
        summary: summary.summary,
        diffs: summary.allDiffs.map((d) => ({
          path: d.path,
          action: d.action,
          linesAdded: d.linesAdded,
          linesRemoved: d.linesRemoved,
        })),
        receipt: summary.receipt,
      };
    }

    const modeMap: Record<string, 'compile' | 'test' | 'run'> = {
      workspace_compile: 'compile',
      workspace_test: 'test',
      workspace_execute: 'run',
    };
    const mode = modeMap[toolName];
    if (!mode) {
      throw new Error(`Unknown MCP tool: ${toolName}`);
    }

    const sandbox = await createIsolatedSandbox(this.syncedFiles);
    try {
      const targetFile =
        typeof args.targetFile === 'string' && args.targetFile.trim()
          ? args.targetFile.trim()
          : undefined;
      return await verifySandboxWorkspace(sandbox.sandboxDir, this.syncedFiles, mode, targetFile);
    } finally {
      await sandbox.cleanup();
    }
  }
}

export const mcpHost = new AutoMindMcpHost();
