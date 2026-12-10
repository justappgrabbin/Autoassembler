import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import type {
  EngineRuntimeMode,
  McpServerStatus,
  SolverFile,
  TranslationScope,
} from '../src/types/automind.ts';
import {
  createIsolatedSandbox,
  inspectWorkspaceFiles,
  sanitizeRelativePath,
  verifyExecutionBoundary,
  verifySandboxWorkspace,
} from './assignmentSandbox.ts';
import {
  getBuiltinPrimitivesSummary,
  runHeadlessAssignment,
} from './headlessSolver.ts';
import { runAcceptanceProofSuite } from './acceptanceSuite.ts';
import { translateSingleFile } from './repoTranslator.ts';
import { missionPlanner } from './plannerEngine.ts';
import { primitiveComposer } from './primitiveComposer.ts';
import { requirementsInterpreter } from './requirementsInterpreter.ts';
import { selfBuilder } from './selfBuilder.ts';
import { morphologicalEngine } from './morphologicalEngine.ts';
import { generativeSystemsEngine } from './generativeSystemsEngine.ts';
import { inspectSubstructure } from './generativeAuthorities/index.ts';
import {
  type AuthenticatedAgent,
  ForbiddenError,
  workspaceStore,
} from './workspaceStore.ts';

const PROTOCOL_VERSION = '2025-03-26';

export interface McpToolSummary {
  name: string;
  description: string;
}

const MCP_TOOL_DIRECTORY: McpToolSummary[] = [
  {
    name: 'workspace_create',
    description:
      'Create a new independent persistent workspace owned by the calling agent (optionally preloaded with files and explicit shares).',
  },
  {
    name: 'workspace_list',
    description:
      'List all persistent workspaces this agent is authorized to access, with revision numbers, file counts, and active job counts.',
  },
  {
    name: 'workspace_select',
    description:
      'Bind this MCP session to a specific authorized workspaceId as its default workspace for subsequent tool calls.',
  },
  {
    name: 'workspace_share',
    description:
      'Grant or revoke explicit read/write access on a workspace you own to another authorized agentId.',
  },
  {
    name: 'workspace_sync',
    description:
      'Synchronize files into a specific workspaceId under a write lock with optimistic expectedRevision conflict protection (zero silent truncation).',
  },
  {
    name: 'workspace_read',
    description:
      'List files or read the complete contents of a file from a resolved workspaceId.',
  },
  {
    name: 'workspace_write_file',
    description:
      'Create or update a file inside a resolved workspaceId under a write lock with expectedRevision conflict rejection.',
  },
  {
    name: 'workspace_dependencies',
    description:
      'Parse imports, exports, languages, line counts, and test files in a resolved workspaceId.',
  },
  {
    name: 'workspace_assemble',
    description:
      'Assemble a resolved workspaceId into layers, dependency edges, diagnostics, and an AutoMind architecture manifest.',
  },
  {
    name: 'workspace_translate',
    description:
      'Code-safely translate human-readable text (docs, comments, or UI strings) inside a workspace file without altering code syntax.',
  },
  {
    name: 'workspace_compile',
    description:
      'Compile and typecheck a resolved workspaceId (tsc --noEmit, node --check, JSON validation) inside an isolated sandbox.',
  },
  {
    name: 'workspace_test',
    description:
      'Execute unit tests (tsx --test / node --test) inside an isolated sandbox on a resolved workspaceId.',
  },
  {
    name: 'workspace_execute',
    description:
      'Execute a target TypeScript or JavaScript script inside an isolated sandbox without host secrets.',
  },
  {
    name: 'workspace_headless_repair',
    description:
      'Run AutoMind native zero-LLM closed-loop repair concurrently on a workspaceId, reusing verified shared learning and preserving full receipts.',
  },
  {
    name: 'assignment_status',
    description:
      'Inspect independent assignment execution jobs, statuses, receipts, diffs, errors, and test results for a workspaceId.',
  },
  {
    name: 'learning_list',
    description:
      'List shared verified learned solutions across authorized agents, including provenance and verification evidence.',
  },
  {
    name: 'workspace_acceptance_suite',
    description:
      'Execute the 8-test zero-LLM acceptance proof suite (Native coding, Learning, Generalization, Composition, Self-build, Recovery, Efficiency, Security).',
  },
  {
    name: 'plan_get',
    description:
      'Inspect the pre-assembly mission plan, roles, ordered steps/duties, and assembly readiness for a resolved workspaceId.',
  },
  {
    name: 'plan_claim_duty',
    description:
      'Claim an outsourced pre-assembly duty whose upstream dependencies are verified so this agent can execute it.',
  },
  {
    name: 'plan_complete_duty',
    description:
      'Submit the completion result (verified or failed) and optional execution receipt ID for an outsourced pre-assembly duty.',
  },
  {
    name: 'workspace_merge',
    description:
      'Deterministically merge multiple authorized app workspaces into a target workspace with conflict-safe paths and a unified manifest (no LLM required).',
  },
  {
    name: 'plan_delegate',
    description:
      'Automatically delegate and load-balance plan roles and duties across active authorized entities (MCP agents and Headless Worker).',
  },
  {
    name: 'plan_autopilot',
    description:
      'Start or pause unsupervised background execution of a preplanned mission in Headless (No LLM) or With LLM mode.',
  },
  {
    name: 'primitives_list',
    description:
      'Inspect all built-in repair primitives, newly discovered native primitives, and distinct composed capabilities with provenance.',
  },
  {
    name: 'requirements_verify',
    description:
      'Interpret a functional request into atomic requirements while preserving previously accepted requirements, and verify each individually in the sandbox.',
  },
  {
    name: 'system_self_build',
    description:
      'Admin-only: run a genuine isolated Self-Build of Autoassembler (source retrieval, dependency resolution, compilation, regression, and version registration).',
  },
  {
    name: 'system_boundary_check',
    description:
      'Execute live hostile probes inside the hardened Linux sandbox to prove filesystem, child-process, network, and secret isolation.',
  },
  {
    name: 'morphology_register_subject',
    description:
      'Register an individual human in Space (Position 5) using their Human Design chart, establishing Ontological Address, Channels, and 4-dimensional projections.',
  },
  {
    name: 'morphology_operate',
    description:
      'Execute any of the 8 Bantu morphological operations (agreement, composition, extraction, extension, inheritance, addition, deletion, transformation) on active constituents.',
  },
  {
    name: 'morphology_constitute_app',
    description:
      'Run decentralized multi-hop local formation and constitute a verified executable application relative to a registered human Subject Space and Mission.',
  },
  {
    name: 'morphology_dual_transform',
    description:
      'Step a constituted formation through the reciprocal Dodecahedron <-> Icosahedron dual transform while preserving internal organization and lineage.',
  },
  {
    name: 'generative_state',
    description:
      'Inspect federated systems (active, partial, dormant/offloaded, dissolved), mesh links, mobile swarms, and upstream authority provenance.',
  },
  {
    name: 'generative_assemble_system',
    description:
      'Contextually assemble a new sandbox-verified computational system with canonical 13-field address, FractalAddressSpace, PhaseSpace, and MorphMir checkpoint relative to a human Subject in Space (Position 5).',
  },
  {
    name: 'generative_suspend_offload',
    description:
      'Capture a lossless MorphMir checkpoint and genuinely offload a system runtime from active RAM while keeping it registered and addressable while dormant.',
  },
  {
    name: 'generative_reconstruct_system',
    description:
      'Restore a suspended or dissolved system from MorphMir storage (exact restoration, versioned reconstruction, or partial instantiation).',
  },
  {
    name: 'generative_mesh_invoke',
    description:
      'Invoke an authorized federated system across the Semantic SpaceTime mesh with optional wake-on-demand while enforcing Base privacy and private-state isolation.',
  },
  {
    name: 'generative_swarm_form',
    description:
      'Form a contextual mobile swarm from existing constituents wired to the 4 established factories (tool-factory, neural-net-maker, model-maker, foundry).',
  },
  {
    name: 'generative_swarm_visit',
    description:
      'Dispatch a mobile swarm across the federated mesh to visit a target system, execute Klein-witnessed factory operations, acquire authorized non-private properties, and deliver contributions.',
  },
  {
    name: 'generative_swarm_recompose',
    description:
      'Recompose an existing swarm into a new formation for a new occasion or purpose while preserving constituent identity, acquired properties, and lineage.',
  },
  {
    name: 'generative_inspect_substructure',
    description:
      'Inspect domain-scoped Human Design Gate/Line/Color/Tone/Base substructure with Ra Uru Hu COLORS p. 40 Base tables, Tone separation, and harmonic involution T(c) = 1 + ((c+2) mod 6).',
  },
];

interface SessionContext {
  sessionId: string;
  agent: AuthenticatedAgent;
  selectedWorkspaceId: string;
  server: McpServer;
  transport: StreamableHTTPServerTransport;
  createdAt: string;
  lastActivityAt: string;
}

function classifyLayer(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (/(weight|config|manifest|package\.json|tsconfig|\.json$)/.test(lower)) {
    return 'config-weights';
  }
  if (/(screen|view|page|component|\.tsx$|\.jsx$|\.html$|\.css$)/.test(lower)) {
    return 'interface-ui';
  }
  if (/(state|store|memory|cache|db|persist)/.test(lower)) {
    return 'state-memory';
  }
  if (/(mesh|router|graph|node|swarm|edge)/.test(lower)) {
    return 'mesh-core';
  }
  return 'automind-engine';
}

function buildAssemblyManifest(workspaceId: string, name: string, revision: number, files: SolverFile[]) {
  const deps = inspectWorkspaceFiles(files);
  const byPath = new Map(deps.map((d) => [d.path, d]));
  const edges: Array<{ from: string; to: string; specifier: string }> = [];
  const diagnostics: Array<{ severity: 'info' | 'warning'; message: string; file?: string }> = [];

  for (const d of deps) {
    for (const imp of d.imports) {
      if (!imp.startsWith('.')) continue;
      const baseDir = d.path.includes('/') ? d.path.slice(0, d.path.lastIndexOf('/')) : '';
      const rawJoined = baseDir ? `${baseDir}/${imp}` : imp;
      const normalized = rawJoined.replace(/^\.\//, '').replace(/\/\.\//g, '/');
      const candidates = [
        normalized,
        `${normalized}.ts`,
        `${normalized}.tsx`,
        `${normalized}.js`,
        `${normalized}.mjs`,
        `${normalized}/index.ts`,
      ];
      const matched = candidates.find((c) => byPath.has(c));
      if (matched) {
        edges.push({ from: d.path, to: matched, specifier: imp });
      } else {
        diagnostics.push({
          severity: 'warning',
          message: `Unresolved relative import "${imp}" in ${d.path}`,
          file: d.path,
        });
      }
    }
  }

  const layers: Record<string, string[]> = {};
  for (const d of deps) {
    const layer = classifyLayer(d.path);
    if (!layers[layer]) layers[layer] = [];
    layers[layer].push(d.path);
  }

  return {
    workspaceId,
    appName: name,
    revision,
    assembledAt: new Date().toISOString(),
    fileCount: files.length,
    totalBytes: files.reduce((acc, f) => acc + Buffer.byteLength(f.content || '', 'utf8'), 0),
    layers,
    edges,
    diagnostics,
    files: deps,
  };
}

function formatToolResult(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function formatToolError(err: unknown) {
  const message = err instanceof Error ? err.message : 'MCP tool execution failed.';
  return {
    isError: true as const,
    content: [
      {
        type: 'text' as const,
        text: message,
      },
    ],
  };
}

class AutoMindMcpHost {
  private enabled: boolean = process.env.MCP_ENABLED === 'true';
  private totalCalls = 0;
  private sessions = new Map<string, SessionContext>();

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): McpServerStatus {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      // Close active MCP sessions cleanly when server is switched off
      for (const s of this.sessions.values()) {
        void s.transport.close().catch(() => {});
        void s.server.close().catch(() => {});
      }
      this.sessions.clear();
    }
    return this.getStatus();
  }

  async rotateAdminToken(): Promise<McpServerStatus> {
    await workspaceStore.rotateAdminToken();
    return this.getStatus();
  }

  getStatus(selectedWorkspaceId?: string): McpServerStatus {
    const targetWsId = selectedWorkspaceId || workspaceStore.getDefaultWorkspaceId();
    const adminAgent: AuthenticatedAgent = {
      id: 'agent_studio_admin',
      name: 'Studio Admin',
      scopes: ['read', 'write', 'execute', 'translate', 'learn', 'admin'],
      allowedWorkspaceIds: '*',
      isAdminPrincipal: true,
    };
    let wsSummary: ReturnType<typeof workspaceStore.toWorkspaceSummary> | null = null;
    try {
      const ws = workspaceStore.getWorkspaceForAgent(adminAgent, targetWsId, 'read');
      wsSummary = workspaceStore.toWorkspaceSummary(ws);
    } catch {
      const fallback = workspaceStore.getWorkspaceForAgent(
        adminAgent,
        workspaceStore.getDefaultWorkspaceId(),
        'read'
      );
      wsSummary = workspaceStore.toWorkspaceSummary(fallback);
    }

    const metrics = workspaceStore.getGlobalMetrics();
    return {
      enabled: this.enabled,
      endpointPath: '/api/mcp',
      protocolVersion: PROTOCOL_VERSION,
      transport: 'streamable-http',
      token: workspaceStore.getAdminToken(),
      activeWorkspaceId: wsSummary.id,
      syncedFileCount: wsSummary.fileCount,
      syncedAppName: wsSummary.name,
      lastSyncedAt: wsSummary.updatedAt,
      totalCalls: this.totalCalls,
      activeSessions: this.sessions.size,
      workspaceCount: metrics.workspaceCount,
      activeAgentCount: metrics.activeAgentCount,
      sharedLearnedCount: metrics.sharedLearnedCount,
      tools: MCP_TOOL_DIRECTORY,
    };
  }

  private resolveDefaultWorkspaceId(agent: AuthenticatedAgent): string {
    const visible = workspaceStore.listWorkspacesForAgent(agent);
    const owned = visible.find((w) => w.ownerAgentId === agent.id);
    if (owned) return owned.id;
    if (visible.length > 0) return visible[0].id;
    return workspaceStore.getDefaultWorkspaceId();
  }

  /**
   * Constructs a standards-compliant MCP Server instance bound to a specific authenticated agent
   * and per-session workspace selection state.
   */
  private createAgentMcpServer(
    agent: AuthenticatedAgent,
    sessionState: { selectedWorkspaceId: string }
  ): McpServer {
    const server = new McpServer(
      {
        name: 'automind-autoassembler-mcp',
        version: '2.0.0',
      },
      {
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
      }
    );

    const resolveWorkspaceId = (explicitId?: string): string => {
      const candidate =
        typeof explicitId === 'string' && explicitId.trim()
          ? explicitId.trim()
          : sessionState.selectedWorkspaceId;
      if (!candidate) {
        throw new Error(
          'No workspaceId provided and no workspace selected in this session. Call workspace_create or workspace_select first.'
        );
      }
      return candidate;
    };

    // 1. workspace_create
    server.registerTool(
      'workspace_create',
      {
        description:
          'Create a new persistent, uniquely identified workspace owned by the calling agent.',
        inputSchema: {
          name: z.string().min(1).max(100).describe('Workspace display name.'),
          id: z
            .string()
            .regex(/^[a-zA-Z0-9_-]{3,64}$/)
            .optional()
            .describe('Optional explicit workspace ID.'),
          files: z
            .array(
              z.object({
                path: z.string(),
                content: z.string(),
              })
            )
            .optional()
            .describe('Optional initial files to populate in the workspace.'),
          select: z
            .boolean()
            .optional()
            .describe('Automatically select this workspace as active in this session (default true).'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const summary = await workspaceStore.createWorkspace(agent, {
            id: args.id,
            name: args.name,
            files: args.files,
          });
          if (args.select !== false) {
            sessionState.selectedWorkspaceId = summary.id;
          }
          return formatToolResult({ ok: true, workspace: summary });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 2. workspace_list
    server.registerTool(
      'workspace_list',
      {
        description:
          'List all persistent workspaces this agent is authorized to view, including revision numbers and active job counts.',
        inputSchema: {},
      },
      async () => {
        this.totalCalls++;
        try {
          const workspaces = workspaceStore.listWorkspacesForAgent(agent);
          return formatToolResult({
            agentId: agent.id,
            agentName: agent.name,
            selectedWorkspaceId: sessionState.selectedWorkspaceId,
            workspaces,
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 3. workspace_select
    server.registerTool(
      'workspace_select',
      {
        description: 'Select an authorized workspaceId as the active workspace for this MCP session.',
        inputSchema: {
          workspaceId: z.string().min(3).max(64).describe('Target workspace ID.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const ws = workspaceStore.getWorkspaceForAgent(agent, args.workspaceId, 'read');
          sessionState.selectedWorkspaceId = ws.id;
          return formatToolResult({
            ok: true,
            selectedWorkspaceId: ws.id,
            workspace: workspaceStore.toWorkspaceSummary(ws),
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 4. workspace_share
    server.registerTool(
      'workspace_share',
      {
        description:
          'Explicitly grant or revoke read/write access on a workspace you own to another agentId.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          targetAgentId: z.string().min(3).describe('Recipient agent ID.'),
          permission: z.enum(['read', 'write', 'revoke']).describe('Permission level or revoke.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const summary = await workspaceStore.shareWorkspace(
            agent,
            wsId,
            args.targetAgentId,
            args.permission
          );
          return formatToolResult({ ok: true, workspace: summary });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 5. workspace_sync
    server.registerTool(
      'workspace_sync',
      {
        description:
          'Synchronize files into a workspace under a write lock with optimistic revision check (never silently truncates files).',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          name: z.string().optional().describe('Optional updated workspace name.'),
          expectedRevision: z
            .number()
            .int()
            .positive()
            .optional()
            .describe('Optimistic concurrency revision check; rejects with conflict if stale.'),
          files: z
            .array(
              z.object({
                path: z.string(),
                content: z.string(),
              })
            )
            .describe('Complete list of files to store in the workspace.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const summary = await workspaceStore.syncWorkspaceFiles(agent, wsId, {
            name: args.name,
            files: args.files,
            expectedRevision: args.expectedRevision,
          });
          return formatToolResult({ ok: true, workspace: summary });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 6. workspace_read
    server.registerTool(
      'workspace_read',
      {
        description:
          'List all files in a workspace or read the full contents of a specific relative file path.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          path: z.string().optional().describe('Optional relative file path to read.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const ws = workspaceStore.getWorkspaceForAgent(agent, wsId, 'read');
          if (args.path && args.path.trim()) {
            const safe = sanitizeRelativePath(args.path.trim());
            const found = ws.files.find((f) => f.path === safe);
            if (!found) {
              throw new Error(`File "${safe}" not found in workspace "${ws.id}".`);
            }
            return formatToolResult({
              workspaceId: ws.id,
              revision: ws.revision,
              path: found.path,
              content: found.content,
              bytes: Buffer.byteLength(found.content, 'utf8'),
            });
          }
          return formatToolResult({
            workspaceId: ws.id,
            name: ws.name,
            revision: ws.revision,
            fileCount: ws.files.length,
            files: ws.files.map((f) => ({
              path: f.path,
              bytes: Buffer.byteLength(f.content, 'utf8'),
            })),
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 7. workspace_write_file
    server.registerTool(
      'workspace_write_file',
      {
        description:
          'Create or update a file inside a workspace under a write lock. Provide expectedRevision to reject conflicting concurrent writes.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          path: z.string().min(1).describe('Relative path of file to create or update.'),
          content: z.string().describe('Complete file content.'),
          expectedRevision: z
            .number()
            .int()
            .positive()
            .optional()
            .describe('Expected workspace revision; if stale, the write is rejected instead of overwriting.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const result = await workspaceStore.writeWorkspaceFile(agent, wsId, {
            path: args.path,
            content: args.content,
            expectedRevision: args.expectedRevision,
          });
          return formatToolResult({ ok: true, ...result });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 8. workspace_dependencies
    server.registerTool(
      'workspace_dependencies',
      {
        description:
          'Inspect imports, exports, languages, line counts, and test files in a workspace.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const ws = workspaceStore.getWorkspaceForAgent(agent, wsId, 'read');
          return formatToolResult({
            workspaceId: ws.id,
            revision: ws.revision,
            dependencies: inspectWorkspaceFiles(ws.files),
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 9. workspace_assemble
    server.registerTool(
      'workspace_assemble',
      {
        description:
          'Assemble workspace files into architectural layers, inferred dependency edges, diagnostics, and a structured AutoMind manifest.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const ws = workspaceStore.getWorkspaceForAgent(agent, wsId, 'read');
          const manifest = buildAssemblyManifest(ws.id, ws.name, ws.revision, ws.files);
          return formatToolResult(manifest);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 10. workspace_translate
    server.registerTool(
      'workspace_translate',
      {
        description:
          'Translate strictly human-readable words (docs, comments, or UI strings) inside a workspace file into targetLanguage while preserving code syntax.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          path: z.string().min(1).describe('Relative file path inside workspace.'),
          targetLanguage: z.string().optional().describe('Target language (default English).'),
          scope: z
            .enum(['docs-only', 'docs-and-comments', 'docs-comments-ui'])
            .optional()
            .describe('Translation scope (default docs-comments-ui).'),
          runtimeMode: z
            .enum(['headless', 'llm'])
            .optional()
            .describe('Use headless offline glossary (default) or llm.'),
          save: z
            .boolean()
            .optional()
            .describe('When true, writes translated file back to workspace under revision lock.'),
          expectedRevision: z
            .number()
            .int()
            .positive()
            .optional()
            .describe('Optional expectedRevision when save=true.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          workspaceStore.assertScope(agent, 'translate');
          const wsId = resolveWorkspaceId(args.workspaceId);
          const ws = workspaceStore.getWorkspaceForAgent(agent, wsId, 'read');
          const safePath = sanitizeRelativePath(args.path);
          const target = ws.files.find((f) => f.path === safePath);
          if (!target) {
            throw new Error(`File "${safePath}" not found in workspace "${ws.id}".`);
          }
          const mode: EngineRuntimeMode = args.runtimeMode === 'llm' ? 'llm' : 'headless';
          const scope: TranslationScope = args.scope || 'docs-comments-ui';
          const result = await translateSingleFile({
            path: safePath,
            content: target.content,
            targetLanguage: args.targetLanguage || 'English',
            scope,
            runtimeMode: mode,
            apiKey: process.env.GEMINI_API_KEY,
          });
          let newRevision = ws.revision;
          if (args.save && result.changed) {
            const writeRes = await workspaceStore.writeWorkspaceFile(agent, ws.id, {
              path: safePath,
              content: result.translatedContent,
              expectedRevision: args.expectedRevision ?? ws.revision,
            });
            newRevision = writeRes.revision;
          }
          return formatToolResult({
            workspaceId: ws.id,
            revision: newRevision,
            ...result,
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 11, 12, 13. workspace_compile / workspace_test / workspace_execute
    const registerSandboxRunner = (
      toolName: 'workspace_compile' | 'workspace_test' | 'workspace_execute',
      mode: 'compile' | 'test' | 'run',
      description: string
    ) => {
      server.registerTool(
        toolName,
        {
          description,
          inputSchema: {
            workspaceId: z
              .string()
              .optional()
              .describe('Target workspace ID (defaults to selected).'),
            targetFile: z
              .string()
              .optional()
              .describe('Optional target script or test file relative path.'),
          },
        },
        async (args) => {
          this.totalCalls++;
          try {
            const wsId = resolveWorkspaceId(args.workspaceId);
            const ws = workspaceStore.getWorkspaceForAgent(agent, wsId, 'execute');
            if (ws.files.length === 0) {
              throw new Error(`Workspace "${ws.id}" has no files loaded.`);
            }
            const snapshot = ws.files.map((f) => ({ ...f }));
            const sandbox = await createIsolatedSandbox(snapshot);
            try {
              const execution = await verifySandboxWorkspace(
                sandbox.sandboxDir,
                snapshot,
                mode,
                args.targetFile?.trim() || undefined
              );
              return formatToolResult({
                workspaceId: ws.id,
                revision: ws.revision,
                execution,
              });
            } finally {
              await sandbox.cleanup();
            }
          } catch (err) {
            return formatToolError(err);
          }
        }
      );
    };

    registerSandboxRunner(
      'workspace_compile',
      'compile',
      'Compile and typecheck a workspace inside an isolated sandbox without host secrets.'
    );
    registerSandboxRunner(
      'workspace_test',
      'test',
      'Run unit tests inside an isolated sandbox on a workspace and return actual results.'
    );
    registerSandboxRunner(
      'workspace_execute',
      'run',
      'Execute a script inside an isolated sandbox without access to host secrets.'
    );

    // 14. workspace_headless_repair (concurrent isolated execution + shared verified learning + receipts)
    server.registerTool(
      'workspace_headless_repair',
      {
        description:
          'Run AutoMind native zero-LLM closed-loop repair concurrently in an isolated sandbox for workspaceId, reusing verified shared learning and saving receipts.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          assignment: z
            .string()
            .optional()
            .describe('Coding assignment or repair goal description.'),
          maxIterations: z
            .number()
            .int()
            .min(1)
            .max(6)
            .optional()
            .describe('Maximum correction cycles (1-6).'),
          verifyMode: z
            .enum(['auto', 'compile', 'test', 'run'])
            .optional()
            .describe('Verification runner mode (default auto).'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const assignmentText =
            args.assignment?.trim() || 'Diagnose and repair workspace without LLM';

          // Start independent job snapshot (releases lock before running sandbox so other workspaces run concurrently!)
          const { job, snapshotFiles } = await workspaceStore.createAssignmentJob(
            agent,
            wsId,
            assignmentText,
            'headless'
          );

          if (snapshotFiles.length === 0) {
            const finalized = await workspaceStore.finalizeAssignmentJob(agent, wsId, job.id, {
              verified: false,
              summary: 'Workspace has no files to inspect or repair.',
              finalFiles: [],
              diffs: [],
              finalVerification: null,
              receipt: null,
              reusedSolutionIds: [],
              error: 'Workspace has no files.',
            });
            return formatToolResult({
              workspaceId: wsId,
              job: finalized.job,
              revision: finalized.revision,
            });
          }

          // Pull shared verified learned solutions if agent has 'learn' or 'read' scope
          const sharedLearned = workspaceStore.listVerifiedLearnedSolutions();

          const summary = await runHeadlessAssignment(
            {
              assignment: assignmentText,
              files: snapshotFiles,
              verifyMode: args.verifyMode || 'auto',
              maxIterations: args.maxIterations,
              learnedSolutions: sharedLearned,
            },
            () => {}
          );

          const finalized = await workspaceStore.finalizeAssignmentJob(agent, wsId, job.id, {
            verified: summary.verified,
            summary: summary.summary,
            finalFiles: summary.finalFiles,
            diffs: summary.allDiffs.map((d) => ({
              path: d.path,
              action: d.action,
              linesAdded: d.linesAdded,
              linesRemoved: d.linesRemoved,
            })),
            finalVerification: summary.finalVerification,
            receipt: summary.receipt ?? null,
            reusedSolutionIds: summary.reusedSolutionIds,
            learnedSolution: summary.verified ? summary.learnedSolution : undefined,
          });

          return formatToolResult({
            workspaceId: wsId,
            jobId: finalized.job.id,
            verified: finalized.job.status === 'verified',
            revision: finalized.revision,
            conflictError: finalized.conflictError,
            summary: finalized.job.summary,
            diffs: finalized.job.diffs,
            finalVerification: finalized.job.finalVerification,
            receipt: finalized.job.receipt,
            learnedSolutionId: finalized.job.learnedSolutionId,
            reusedSolutionIds: finalized.job.reusedSolutionIds,
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 15. assignment_status
    server.registerTool(
      'assignment_status',
      {
        description:
          'Get independent assignment execution records, receipts, diffs, errors, and test results for a workspaceId.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          jobId: z.string().optional().describe('Optional specific job ID.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const jobs = workspaceStore.getWorkspaceJobs(agent, wsId, args.jobId);
          return formatToolResult({
            workspaceId: wsId,
            count: jobs.length,
            jobs,
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 16. learning_list
    server.registerTool(
      'learning_list',
      {
        description:
          'Inspect shared verified learned solutions retained from prior verified repairs, including provenance and test evidence.',
        inputSchema: {},
      },
      async () => {
        this.totalCalls++;
        try {
          workspaceStore.assertScope(agent, 'learn');
          const solutions = workspaceStore.listVerifiedLearnedSolutions();
          return formatToolResult({
            count: solutions.length,
            solutions,
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 17. workspace_acceptance_suite
    server.registerTool(
      'workspace_acceptance_suite',
      {
        description:
          'Execute the 8-test zero-LLM acceptance proof suite inside isolated sandboxes.',
        inputSchema: {},
      },
      async () => {
        this.totalCalls++;
        try {
          workspaceStore.assertScope(agent, 'execute');
          const report = await runAcceptanceProofSuite();
          return formatToolResult(report);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 18. plan_get
    server.registerTool(
      'plan_get',
      {
        description:
          'Read the pre-assembly mission plan, assigned roles, ordered steps/duties, and readiness state for a workspaceId.',
        inputSchema: {
          workspaceId: z
            .string()
            .optional()
            .describe('Target workspace ID (defaults to selected).'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const plan = missionPlanner.getPlanForAgent(agent, wsId);
          return formatToolResult({
            workspaceId: wsId,
            hasPlan: Boolean(plan),
            plan,
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 19. plan_claim_duty
    server.registerTool(
      'plan_claim_duty',
      {
        description:
          'Claim an unblocked pre-assembly duty assigned or outsourced to your agent inside a workspace.',
        inputSchema: {
          workspaceId: z
            .string()
            .optional()
            .describe('Target workspace ID (defaults to selected).'),
          dutyId: z.string().min(3).describe('The ID of the duty to claim.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const result = await missionPlanner.claimDuty(agent, wsId, args.dutyId);
          return formatToolResult({ ok: true, workspaceId: wsId, ...result });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 20. plan_complete_duty
    server.registerTool(
      'plan_complete_duty',
      {
        description:
          'Mark a pre-assembly duty as verified or failed with a concise outcome summary and optional receipt ID.',
        inputSchema: {
          workspaceId: z
            .string()
            .optional()
            .describe('Target workspace ID (defaults to selected).'),
          dutyId: z.string().min(3).describe('The ID of the duty to complete.'),
          status: z.enum(['verified', 'failed']).describe('Outcome status for the duty.'),
          outputSummary: z
            .string()
            .min(1)
            .describe('Summary of what was produced, repaired, translated, or verified.'),
          verifiedReceiptId: z
            .string()
            .optional()
            .describe('Optional sandbox or assignment verification receipt ID.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const result = await missionPlanner.completeDuty(agent, wsId, args.dutyId, {
            status: args.status,
            outputSummary: args.outputSummary,
            verifiedReceiptId: args.verifiedReceiptId,
          });
          return formatToolResult({ ok: true, workspaceId: wsId, ...result });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 21. workspace_merge
    server.registerTool(
      'workspace_merge',
      {
        description:
          'Merge multiple authorized workspaces into a target workspace deterministically without an LLM.',
        inputSchema: {
          targetWorkspaceId: z
            .string()
            .optional()
            .describe('Destination workspace ID (defaults to selected).'),
          sourceWorkspaceIds: z
            .array(z.string().min(3))
            .min(1)
            .describe('List of authorized source workspace IDs to merge.'),
          strategy: z
            .enum(['namespace', 'flat'])
            .optional()
            .describe('Path merge strategy (default namespace).'),
          mergedAppName: z.string().optional().describe('Optional display name for the merged app.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const targetId = resolveWorkspaceId(args.targetWorkspaceId);
          const merged = await missionPlanner.mergeWorkspaces(agent, targetId, {
            sourceWorkspaceIds: args.sourceWorkspaceIds,
            strategy: args.strategy,
            mergedAppName: args.mergedAppName,
          });
          return formatToolResult({
            ok: true,
            targetWorkspaceId: merged.targetWorkspaceId,
            mergedAppName: merged.mergedAppName,
            totalFiles: merged.totalFiles,
            manifestPath: merged.manifestPath,
            revision: merged.revision,
            sourceWorkspaces: merged.sourceWorkspaces,
            conflictRenames: merged.conflictRenames,
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 22. plan_delegate
    server.registerTool(
      'plan_delegate',
      {
        description:
          'Automatically distribute and load-balance mission duties across active authorized entities.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          includeExternalAgents: z.boolean().optional(),
          includeHeadlessWorker: z.boolean().optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const result = await missionPlanner.autoDelegateDuties(agent, wsId, {
            includeExternalAgents: args.includeExternalAgents,
            includeHeadlessWorker: args.includeHeadlessWorker,
          });
          return formatToolResult({ ok: true, workspaceId: wsId, ...result });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 23. plan_autopilot
    server.registerTool(
      'plan_autopilot',
      {
        description:
          'Start or pause unsupervised background execution of a workspace mission plan.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          action: z.enum(['start', 'pause']).describe('Start or pause unsupervised autopilot.'),
          runtimeMode: z.enum(['headless', 'llm']).optional(),
          allowExternalDelegation: z.boolean().optional(),
          fallbackToHeadlessIfIdle: z.boolean().optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const plan =
            args.action === 'pause'
              ? await missionPlanner.pauseAutopilot(agent, wsId)
              : await missionPlanner.startAutopilot(agent, wsId, {
                  runtimeMode: args.runtimeMode || 'headless',
                  allowExternalDelegation: args.allowExternalDelegation,
                  fallbackToHeadlessIfIdle: args.fallbackToHeadlessIfIdle,
                  apiKey: process.env.GEMINI_API_KEY,
                });
          return formatToolResult({ ok: true, workspaceId: wsId, autopilot: plan.autopilot, readiness: plan.assemblyReadiness });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 24. primitives_list
    server.registerTool(
      'primitives_list',
      {
        description:
          'List built-in primitives, discovered native primitives, and distinct reusable composed capabilities with provenance.',
        inputSchema: {},
      },
      async () => {
        this.totalCalls++;
        const builtins = getBuiltinPrimitivesSummary();
        const stored = primitiveComposer.listStoredPrimitives();
        return formatToolResult({
          builtinCount: builtins.length,
          discoveredCount: stored.filter((p) => p.kind === 'discovered').length,
          composedCount: stored.filter((p) => p.kind === 'composed').length,
          builtins,
          discovered: stored.filter((p) => p.kind === 'discovered'),
          composed: stored.filter((p) => p.kind === 'composed'),
        });
      }
    );

    // 25. requirements_verify
    server.registerTool(
      'requirements_verify',
      {
        description:
          'Interpret functional requirements (preserving previously accepted requirements) and verify each requirement individually against workspace files.',
        inputSchema: {
          workspaceId: z.string().optional().describe('Target workspace ID (defaults to selected).'),
          request: z.string().optional().describe('Optional new request text to interpret and merge with preserved requirements.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const wsId = resolveWorkspaceId(args.workspaceId);
          const ws = workspaceStore.getWorkspaceForAgent(agent, wsId, 'read');
          const state = await requirementsInterpreter.verifyRequirementsAgainstWorkspace(
            wsId,
            ws.files,
            args.request
          );
          return formatToolResult(state);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 26. system_self_build
    server.registerTool(
      'system_self_build',
      {
        description:
          'Admin-only: run a genuine isolated Self-Build of Autoassembler (source copy, dependency resolution, tsc/vite compilation, regression, version registration).',
        inputSchema: {
          label: z.string().optional().describe('Optional release/build label.'),
          runFullBundleBuild: z.boolean().optional().describe('Set true to also run full vite production build.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.isAdminPrincipal && !agent.scopes.includes('admin')) {
            throw new ForbiddenError('Admin scope is required to invoke system_self_build.');
          }
          const report = await selfBuilder.runGenuineSelfBuild({
            label: args.label,
            runFullBundleBuild: args.runFullBundleBuild === true,
          });
          return formatToolResult(report);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 27. system_boundary_check
    server.registerTool(
      'system_boundary_check',
      {
        description:
          'Run live hostile probes inside the hardened Linux execution sandbox to verify filesystem, child-process, network, and secret isolation.',
        inputSchema: {},
      },
      async () => {
        this.totalCalls++;
        try {
          const report = await verifyExecutionBoundary();
          return formatToolResult(report);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 28. morphology_register_subject
    server.registerTool(
      'morphology_register_subject',
      {
        description:
          'Register an individual human in Space (Position 5) via their Human Design chart (birth data or explicit Gates/Lines), establishing Ontological Address and 4D projections.',
        inputSchema: {
          displayName: z.string().min(1).describe('Name of the human occupying Space (Position 5).'),
          birthDate: z.string().optional().describe('Optional YYYY-MM-DD birth date.'),
          birthTime: z.string().optional().describe('Optional HH:MM birth time.'),
          birthLocation: z.string().optional().describe('Optional birth city/region.'),
          explicitProfile: z.string().optional().describe('Optional Human Design profile (e.g. "4/6").'),
          explicitGates: z
            .array(
              z.object({
                gate: z.number().int().min(1).max(64),
                line: z.number().int().min(1).max(6).optional(),
                polarity: z.enum(['personality', 'design']).optional(),
                planet: z.string().optional(),
              })
            )
            .optional()
            .describe('Optional explicit Human Design Gate activations (1-64).'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('write') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Registering a subject requires write scope.');
          }
          const subject = await morphologicalEngine.registerSubject({
            displayName: args.displayName,
            birthDate: args.birthDate,
            birthTime: args.birthTime,
            birthLocation: args.birthLocation,
            explicitProfile: args.explicitProfile,
            explicitGates: args.explicitGates,
          });
          return formatToolResult({ ok: true, subject });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 29. morphology_operate
    server.registerTool(
      'morphology_operate',
      {
        description:
          'Execute one of the 8 Bantu morphological operations (agreement, composition, extraction, extension, inheritance, addition, deletion, transformation) on active system constituents.',
        inputSchema: {
          operation: z.enum([
            'agreement',
            'composition',
            'extraction',
            'extension',
            'inheritance',
            'addition',
            'deletion',
            'transformation',
          ]),
          primaryId: z.string().min(1),
          secondaryId: z.string().optional(),
          subjectId: z.string().optional(),
          workspaceId: z.string().optional(),
          extension: z
            .enum(['causative', 'applicative', 'reciprocal', 'stative', 'passive', 'reversive'])
            .optional(),
          targetConcord: z
            .enum([
              'cl1-subject',
              'cl3-channel',
              'cl5-pod',
              'cl7-tool',
              'cl9-gate',
              'cl11-knowledge',
              'cl15-process',
              'cl16-space',
            ])
            .optional(),
          propertyKey: z.string().optional(),
          propertyValue: z.string().optional(),
          extractSymbol: z.string().optional(),
          gateNumber: z.number().int().min(1).max(64).optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('write') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Morphological operations require write scope.');
          }
          const wsId = resolveWorkspaceId(args.workspaceId);
          workspaceStore.getWorkspaceForAgent(agent, wsId, 'read');
          const outcome = await morphologicalEngine.executeMorphologicalOperation({
            ...args,
            workspaceId: wsId,
          });
          return formatToolResult({ ok: true, ...outcome });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 30. morphology_constitute_app
    server.registerTool(
      'morphology_constitute_app',
      {
        description:
          'Run decentralized local formation and constitute an executable, sandbox-verified application relative to a registered human Subject (Space) and Mission.',
        inputSchema: {
          subjectId: z.string().min(1).describe('Registered subject ID.'),
          mission: z.string().min(3).describe('Mission establishing the purpose of composition.'),
          workspaceId: z.string().optional(),
          maxRounds: z.number().int().min(2).max(5).optional(),
          dualDepth: z.number().int().min(2).max(4).optional(),
          verifyInSandbox: z.boolean().optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('execute') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Constituting and verifying an application requires execute scope.');
          }
          const wsId = resolveWorkspaceId(args.workspaceId);
          const ws = workspaceStore.getWorkspaceForAgent(agent, wsId, 'read');
          const formation = await morphologicalEngine.constituteSubjectMissionApp({
            subjectId: args.subjectId,
            mission: args.mission,
            workspaceId: wsId,
            workspaceFilesOverride: ws.files,
            maxRounds: args.maxRounds,
            dualDepth: args.dualDepth,
            verifyInSandbox: args.verifyInSandbox !== false,
          });
          return formatToolResult({
            ok: true,
            formationId: formation.id,
            subjectAddress: formation.subjectAddress,
            missionAddress: formation.missionAddress,
            directBindingsCount: formation.directBindingsCount,
            indirectBindingsCount: formation.indirectBindingsCount,
            dualLevels: formation.dualHierarchy.length,
            integrityChecks: formation.integrityChecks,
            sandboxVerification: formation.sandboxVerification,
            filePaths: formation.constitutedFiles.map((f) => f.path),
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 31. morphology_dual_transform
    server.registerTool(
      'morphology_dual_transform',
      {
        description:
          'Recursively lift an existing formation through the reciprocal Dodecahedron <-> Icosahedron dual transform while preserving internal organization and lineage.',
        inputSchema: {
          formationId: z.string().min(1).describe('Formation ID to lift to the next dual level.'),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('write') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Dual geometry transforms require write scope.');
          }
          const result = await morphologicalEngine.stepDualRecursion(args.formationId);
          return formatToolResult({
            ok: true,
            formationId: result.formation.id,
            newLevel: result.newLevel,
            totalLevels: result.formation.dualHierarchy.length,
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 32. generative_state
    server.registerTool(
      'generative_state',
      {
        description:
          'Inspect federated systems, mesh links, mobile swarms, and upstream authority provenance scoped to the calling agent.',
        inputSchema: {
          subjectId: z.string().optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const snapshot = await generativeSystemsEngine.getSnapshot(
            agent.id,
            args.subjectId ?? null
          );
          return formatToolResult({ ok: true, ...snapshot });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 33. generative_assemble_system
    server.registerTool(
      'generative_assemble_system',
      {
        description:
          'Assemble a new sandbox-verified computational system relative to a human Subject (Space Position 5), purpose, and occasion.',
        inputSchema: {
          name: z.string().min(1),
          purpose: z.string().min(3),
          occasion: z.string().min(1),
          subjectId: z.string().optional(),
          visibility: z.enum(['private', 'federated']).optional(),
          verifyInSandbox: z.boolean().optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('execute') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Assembling a generative system requires execute scope.');
          }
          const system = await generativeSystemsEngine.assembleGenerativeSystem({
            name: args.name,
            purpose: args.purpose,
            occasion: args.occasion,
            subjectId: args.subjectId,
            actorAgentId: agent.id,
            visibility: args.visibility,
            verifyInSandbox: args.verifyInSandbox !== false,
          });
          return formatToolResult({ ok: true, system });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 34. generative_suspend_offload
    server.registerTool(
      'generative_suspend_offload',
      {
        description:
          'Checkpoint a system to MorphMir storage and genuinely offload its active runtime from RAM while keeping it addressable.',
        inputSchema: {
          systemId: z.string().min(1),
          reason: z.string().optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('write') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Suspending a system requires write scope.');
          }
          const result = await generativeSystemsEngine.suspendAndOffload(
            args.systemId,
            agent.id,
            args.reason
          );
          return formatToolResult({ ok: true, ...result });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 35. generative_reconstruct_system
    server.registerTool(
      'generative_reconstruct_system',
      {
        description:
          'Reconstruct a suspended or dissolved system from MorphMir storage (exact restoration, versioned reconstruction, or partial instantiation).',
        inputSchema: {
          systemId: z.string().min(1),
          versionId: z.string().optional(),
          partialConstituentIds: z.array(z.string()).optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('write') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Reconstructing a system requires write scope.');
          }
          const result = await generativeSystemsEngine.reconstructSystem({
            systemId: args.systemId,
            actorAgentId: agent.id,
            versionId: args.versionId,
            partialConstituentIds: args.partialConstituentIds,
          });
          return formatToolResult({ ok: true, ...result });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 36. generative_mesh_invoke
    server.registerTool(
      'generative_mesh_invoke',
      {
        description:
          'Invoke a federated system across the mesh with optional wake-on-demand while enforcing permissions and private-state isolation.',
        inputSchema: {
          fromSystemId: z.string().min(1),
          targetSystemId: z.string().min(1),
          action: z.string().min(1),
          autoWake: z.boolean().optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('execute') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Federated mesh invocation requires execute scope.');
          }
          const outcome = await generativeSystemsEngine.invokeAcrossMesh({
            fromSystemId: args.fromSystemId,
            targetSystemId: args.targetSystemId,
            actorAgentId: agent.id,
            action: args.action,
            autoWake: args.autoWake !== false,
          });
          return formatToolResult(outcome);
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 37. generative_swarm_form
    server.registerTool(
      'generative_swarm_form',
      {
        description:
          'Form a contextual mobile swarm from existing constituents using the 4 established factory authorities.',
        inputSchema: {
          name: z.string().min(1),
          purpose: z.string().min(3),
          occasion: z.string().min(1),
          subjectId: z.string().optional(),
          constituentIds: z.array(z.string()).optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('write') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Forming a swarm requires write scope.');
          }
          const swarm = await generativeSystemsEngine.formSwarm({
            name: args.name,
            purpose: args.purpose,
            occasion: args.occasion,
            subjectId: args.subjectId,
            actorAgentId: agent.id,
            constituentIds: args.constituentIds,
          });
          return formatToolResult({ ok: true, swarm });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 38. generative_swarm_visit
    server.registerTool(
      'generative_swarm_visit',
      {
        description:
          'Dispatch a mobile swarm to visit a target system, execute Klein-witnessed factory steps, acquire non-private properties, and contribute.',
        inputSchema: {
          swarmId: z.string().min(1),
          targetSystemId: z.string().min(1),
          intent: z.string().min(2),
          autoWake: z.boolean().optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('execute') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Dispatching a swarm visit requires execute scope.');
          }
          const result = await generativeSystemsEngine.visitSystem({
            swarmId: args.swarmId,
            targetSystemId: args.targetSystemId,
            actorAgentId: agent.id,
            intent: args.intent,
            autoWake: args.autoWake !== false,
          });
          return formatToolResult({
            ok: true,
            visit: result.visit,
            swarmLifecycle: result.swarm.lifecycle,
            targetLifecycle: result.targetSystem.lifecycle,
          });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 39. generative_swarm_recompose
    server.registerTool(
      'generative_swarm_recompose',
      {
        description:
          'Recompose an existing swarm into a new formation for a new occasion/purpose while preserving constituent identity, acquired properties, and lineage.',
        inputSchema: {
          sourceSwarmId: z.string().min(1),
          name: z.string().min(1),
          purpose: z.string().min(3),
          occasion: z.string().min(1),
          subjectId: z.string().optional(),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          if (!agent.scopes.includes('write') && !agent.isAdminPrincipal) {
            throw new ForbiddenError('Recomposing a swarm requires write scope.');
          }
          const swarm = await generativeSystemsEngine.recomposeSwarm({
            sourceSwarmId: args.sourceSwarmId,
            name: args.name,
            purpose: args.purpose,
            occasion: args.occasion,
            subjectId: args.subjectId,
            actorAgentId: agent.id,
          });
          return formatToolResult({ ok: true, swarm });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // 40. generative_inspect_substructure
    server.registerTool(
      'generative_inspect_substructure',
      {
        description:
          'Inspect domain-scoped Human Design Gate/Line/Color/Tone/Base substructure with Ra Uru Hu COLORS p. 40 Base table and harmonic involution T(c) = 1 + ((c+2) mod 6).',
        inputSchema: {
          gate: z.number().int().min(1).max(64),
          line: z.number().int().min(1).max(6),
          color: z.number().int().min(1).max(6),
          tone: z.number().int().min(1).max(6),
          base: z.number().int().min(1).max(5),
          domain: z.enum(['motivation', 'determination', 'environment', 'view']),
        },
      },
      async (args) => {
        this.totalCalls++;
        try {
          const report = inspectSubstructure(args);
          return formatToolResult({ ok: true, report });
        } catch (err) {
          return formatToolError(err);
        }
      }
    );

    // MCP Resources scoped to the active session's authorized workspace
    server.registerResource(
      'workspace-manifest',
      'automind://workspace/manifest',
      {
        description: 'Live workspace summary for the active session workspace.',
        mimeType: 'application/json',
      },
      async () => {
        const wsId = resolveWorkspaceId();
        const ws = workspaceStore.getWorkspaceForAgent(agent, wsId, 'read');
        return {
          contents: [
            {
              uri: 'automind://workspace/manifest',
              mimeType: 'application/json',
              text: JSON.stringify(workspaceStore.toWorkspaceSummary(ws), null, 2),
            },
          ],
        };
      }
    );

    return server;
  }

  /**
   * Handles standards-compliant MCP Streamable HTTP requests (POST, GET, DELETE)
   * using the official @modelcontextprotocol/sdk StreamableHTTPServerTransport.
   */
  async handleStreamableHttpRequest(
    req: IncomingMessage & { method?: string; headers: Record<string, string | string[] | undefined> },
    res: ServerResponse,
    parsedBody: unknown,
    agent: AuthenticatedAgent
  ): Promise<void> {
    const rawSessionHeader = req.headers['mcp-session-id'];
    const sessionId = Array.isArray(rawSessionHeader)
      ? rawSessionHeader[0]
      : rawSessionHeader;

    // Case 1: Existing stateful session
    if (sessionId) {
      const existing = this.sessions.get(sessionId);
      if (!existing) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32001, message: `Unknown or expired MCP session: ${sessionId}` },
            id: null,
          })
        );
        return;
      }

      // Prevent cross-agent session hijacking!
      if (existing.agent.id !== agent.id && !agent.isAdminPrincipal) {
        throw new ForbiddenError(
          `MCP session "${sessionId}" belongs to another agent and cannot be accessed by "${agent.name}".`
        );
      }

      existing.lastActivityAt = new Date().toISOString();
      await existing.transport.handleRequest(req, res, parsedBody);
      if (req.method === 'DELETE') {
        this.sessions.delete(sessionId);
      }
      return;
    }

    // Case 2: POST without session ID
    if (req.method === 'POST') {
      const bodyObj =
        parsedBody && typeof parsedBody === 'object'
          ? (parsedBody as { method?: string })
          : {};
      const isInitialize = bodyObj.method === 'initialize';

      if (isInitialize) {
        // Stateful Streamable HTTP session for concurrent clients (ChatGPT, AutoMind, SDK clients)
        const sessionState = {
          selectedWorkspaceId: this.resolveDefaultWorkspaceId(agent),
        };
        const server = this.createAgentMcpServer(agent, sessionState);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          enableJsonResponse: true,
          onsessioninitialized: (sid) => {
            const now = new Date().toISOString();
            this.sessions.set(sid, {
              sessionId: sid,
              agent,
              selectedWorkspaceId: sessionState.selectedWorkspaceId,
              server,
              transport,
              createdAt: now,
              lastActivityAt: now,
            });
          },
        });

        transport.onclose = () => {
          if (transport.sessionId) {
            this.sessions.delete(transport.sessionId);
          }
          void server.close().catch(() => {});
        };

        await server.connect(transport);
        await transport.handleRequest(req, res, parsedBody);
        return;
      }

      // Stateless Streamable HTTP fallback for single-shot JSON-RPC calls (e.g. direct tools/list)
      const statelessState = {
        selectedWorkspaceId: this.resolveDefaultWorkspaceId(agent),
      };
      const server = this.createAgentMcpServer(agent, statelessState);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on('close', () => {
        void transport.close().catch(() => {});
        void server.close().catch(() => {});
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
      return;
    }

    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Missing mcp-session-id header for GET/DELETE Streamable HTTP request.',
        },
        id: null,
      })
    );
  }
}

export const mcpHost = new AutoMindMcpHost();
