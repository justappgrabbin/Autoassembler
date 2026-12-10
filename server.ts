import 'dotenv/config';
import express from 'express';
import { createSwarmWorkerController } from './server/swarmWorkerController.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  createIsolatedSandbox,
  inspectWorkspaceFiles,
  verifyExecutionBoundary,
  verifySandboxWorkspace,
} from './server/assignmentSandbox.ts';
import {
  runAutonomousAssignment,
  type SolverRunInput,
} from './server/assignmentOrchestrator.ts';
import {
  getBuiltinPrimitivesSummary,
  runHeadlessAssignment,
} from './server/headlessSolver.ts';
import { primitiveComposer } from './server/primitiveComposer.ts';
import { requirementsInterpreter } from './server/requirementsInterpreter.ts';
import { selfBuilder } from './server/selfBuilder.ts';
import {
  BANTU_CONCORD_META,
  BANTU_EXTENSION_META,
  HUMAN_DESIGN_CHANNELS,
  morphologicalEngine,
} from './server/morphologicalEngine.ts';
import { generativeSystemsEngine } from './server/generativeSystemsEngine.ts';
import {
  BASE_TABLE,
  COLOR_DOMAIN_TABLES,
  DIMENSIONAL_MAPPING_RECONCILIATION,
  TONE_TABLE,
  getAuthorityProvenance,
  inspectSubstructure,
} from './server/generativeAuthorities/index.ts';
import { runAcceptanceProofSuite } from './server/acceptanceSuite.ts';
import { mcpHost } from './server/mcpServer.ts';
import {
  AuthError,
  ForbiddenError,
  NotFoundError,
  RevisionConflictError,
  WorkspaceLimitError,
  workspaceStore,
  type AuthenticatedAgent,
} from './server/workspaceStore.ts';
import { runMultiAgentVerification } from './server/multiAgentVerification.ts';
import {
  importPublicGitHubRepo,
  translateSingleFile,
} from './server/repoTranslator.ts';
import { missionPlanner } from './server/plannerEngine.ts';
import {
  fetchGitHubRepoTree,
  grabGitHubFiles,
  searchGitHubRepos,
} from './server/githubGrabber.ts';
import {
  fetchArxivPaper,
  implementArxivPaper,
  searchArxivPapers,
} from './server/arxivEngine.ts';
import { auditWorkspaceCode, runCodeCorrection } from './server/codeCorrector.ts';
import type {
  AgentScope,
  ArxivPaper,
  ArxivTargetLanguage,
  CodeCorrectPreset,
  EngineRuntimeMode,
  MissionPlan,
  PlannerRole,
  SolverFile,
  SolverRunnerKind,
  TranslationScope,
} from './src/types/automind.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = (process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';
const TRUST_PROXY_RAW = (process.env.TRUST_PROXY ?? '1').trim().toLowerCase();
const CORS_ALLOWED_ORIGINS = (process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s.length > 0 && s !== '*');

interface PieceSummaryInput {
  id: string;
  name: string;
  role: string;
  layer: string;
  included: boolean;
  byteSize: number;
  content?: string;
}

interface NavItemInput {
  id: string;
  pieceId?: string;
  label: string;
  visibleInNav: boolean;
  isHome: boolean;
  externalUrl?: string;
}

interface ScreenLinkInput {
  id: string;
  fromPieceId: string;
  targetPieceId?: string;
  externalUrl?: string;
  label: string;
}

interface ChatMessageInput {
  role: string;
  author: string;
  body: string;
  appliedChanges?: string[];
}

interface RequestChatBody {
  message: string;
  threadTitle?: string;
  targetPieceId?: string;
  history?: ChatMessageInput[];
  workspace: {
    appName: string;
    navStyle: string;
    showBrandHeader: boolean;
    navItems: NavItemInput[];
    screenLinks: ScreenLinkInput[];
    pieces: PieceSummaryInput[];
  };
}

function formatWorkspaceContext(body: RequestChatBody): string {
  const { workspace, targetPieceId } = body;
  const pieces = Array.isArray(workspace?.pieces) ? workspace.pieces : [];
  const navItems = Array.isArray(workspace?.navItems) ? workspace.navItems : [];
  const screenLinks = Array.isArray(workspace?.screenLinks) ? workspace.screenLinks : [];

  const pieceIndexLines = pieces.map((p) => {
    const sizeKb = (Math.max(0, p.byteSize || 0) / 1024).toFixed(1);
    return `- id="${p.id}" name="${p.name}" role=${p.role} layer=${p.layer} included=${p.included} size=${sizeKb}KB`;
  });

  const navLines = navItems.map(
    (n, idx) =>
      `${idx + 1}. navId="${n.id}" label="${n.label}" pieceId="${n.pieceId || ''}" visible=${n.visibleInNav} home=${n.isHome}${n.externalUrl ? ` url="${n.externalUrl}"` : ''}`
  );

  const linkLines = screenLinks.map(
    (l) =>
      `- "${l.label}": from="${l.fromPieceId}" -> ${l.targetPieceId ? `to="${l.targetPieceId}"` : `url="${l.externalUrl}"`}`
  );

  // Include file source excerpts for the targeted piece + screen pieces + relevant mentioned pieces (capped for prompt budget)
  const lowerMsg = (body.message || '').toLowerCase();
  const scoredPieces = pieces
    .filter((p) => typeof p.content === 'string' && p.content.length > 0)
    .map((p) => {
      let score = 0;
      if (targetPieceId && p.id === targetPieceId) score += 100;
      const base = p.name.toLowerCase().replace(/\.[^.]+$/, '');
      if (base.length >= 3 && lowerMsg.includes(base)) score += 60;
      if (p.role === 'screen') score += 30;
      if (p.included) score += 10;
      return { piece: p, score };
    })
    .sort((a, b) => b.score - a.score);

  const MAX_TOTAL_CODE_CHARS = 36000;
  const MAX_PER_FILE_CHARS = 7000;
  let usedChars = 0;
  const codeExcerpts: string[] = [];

  for (const { piece } of scoredPieces) {
    if (usedChars >= MAX_TOTAL_CODE_CHARS) break;
    const raw = piece.content || '';
    const sliceLen = Math.min(raw.length, MAX_PER_FILE_CHARS, MAX_TOTAL_CODE_CHARS - usedChars);
    if (sliceLen <= 0) break;
    const excerpt = raw.slice(0, sliceLen);
    const truncated = raw.length > sliceLen ? '\n/* ... truncated ... */' : '';
    codeExcerpts.push(
      `### FILE: ${piece.name} (id: ${piece.id}, role: ${piece.role}, layer: ${piece.layer})\n\`\`\`\n${excerpt}${truncated}\n\`\`\``
    );
    usedChars += sliceLen;
  }

  return [
    `CURRENT APP NAME: ${workspace?.appName || 'AutoMind'}`,
    `NAVIGATION STYLE: ${workspace?.navStyle || 'top-bar'} (showBrandHeader: ${workspace?.showBrandHeader !== false})`,
    '',
    'CURRENT NAVIGATION ORDER:',
    navLines.length > 0 ? navLines.join('\n') : '(no navigation items yet)',
    '',
    'CURRENT SCREEN LINKS:',
    linkLines.length > 0 ? linkLines.join('\n') : '(no custom screen links yet)',
    '',
    `PROJECT PIECES (${pieces.length} total):`,
    pieceIndexLines.length > 0 ? pieceIndexLines.join('\n') : '(workspace currently has no uploaded files yet)',
    '',
    codeExcerpts.length > 0 ? 'RELEVANT FILE CONTENTS:\n' + codeExcerpts.join('\n\n') : '',
  ]
    .filter(Boolean)
    .join('\n');
}

const REQUEST_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        'A clear, friendly, plain-language response explaining what changes were made (or asking a short clarifying question if the user only asked a question without requesting an edit).',
    },
    actions: {
      type: Type.ARRAY,
      description:
        'Concrete workspace modifications to apply immediately. Leave empty if the user is only asking a question or brainstorming.',
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            enum: [
              'rename_app',
              'create_page',
              'update_piece',
              'remove_piece',
              'set_nav_style',
              'reorder_nav',
              'rename_nav_item',
              'toggle_nav_visibility',
              'set_home',
              'add_screen_link',
              'add_external_link',
            ],
          },
          appName: {
            type: Type.STRING,
            description: 'For rename_app: the new application name.',
          },
          title: {
            type: Type.STRING,
            description: 'For create_page: human-readable page title (e.g. "Swarm Controls", "Settings").',
          },
          fileName: {
            type: Type.STRING,
            description: 'For create_page: clean React TSX filename like "SwarmControlsScreen.tsx".',
          },
          description: {
            type: Type.STRING,
            description: 'For create_page: one-line summary of the page.',
          },
          code: {
            type: Type.STRING,
            description:
              'For create_page or update_piece: complete, working, self-contained React TSX component (export default function ...) using Tailwind CSS classes and React hooks, or valid JSON/HTML/JS if updating a non-TSX file. Never use placeholders or ellipsis.',
          },
          pieceId: {
            type: Type.STRING,
            description: 'For update_piece or remove_piece: exact id of the existing piece.',
          },
          pieceName: {
            type: Type.STRING,
            description: 'For update_piece or remove_piece: exact name of the existing piece.',
          },
          navStyle: {
            type: Type.STRING,
            enum: ['top-bar', 'side-menu', 'bottom-tabs'],
            description: 'For set_nav_style: layout navigation style.',
          },
          showBrandHeader: {
            type: Type.BOOLEAN,
            description: 'For set_nav_style: whether to show the brand header bar.',
          },
          orderedTargets: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              'For reorder_nav: ordered list of nav item labels, piece names, or navIds from first to last.',
          },
          target: {
            type: Type.STRING,
            description:
              'For rename_nav_item, toggle_nav_visibility, or set_home: existing nav item label, piece name, or navId.',
          },
          newLabel: {
            type: Type.STRING,
            description: 'For rename_nav_item: the updated label.',
          },
          visible: {
            type: Type.BOOLEAN,
            description: 'For toggle_nav_visibility: true to show in nav, false to hide.',
          },
          makeHome: {
            type: Type.BOOLEAN,
            description: 'For create_page: true if this new page should become the starting home screen.',
          },
          addToNav: {
            type: Type.BOOLEAN,
            description: 'For create_page: true to add this page to the app navigation bar (default true).',
          },
          fromTarget: {
            type: Type.STRING,
            description:
              'For add_screen_link or add_external_link: source screen label, piece name, or pieceId.',
          },
          toTarget: {
            type: Type.STRING,
            description: 'For add_screen_link: destination screen label, piece name, or pieceId.',
          },
          label: {
            type: Type.STRING,
            description: 'For add_screen_link or add_external_link: visible button or nav link text.',
          },
          externalUrl: {
            type: Type.STRING,
            description: 'For add_external_link: full https:// URL.',
          },
          summary: {
            type: Type.STRING,
            description: 'Short plain-language description of what this single action changed.',
          },
        },
        required: ['type'],
      },
    },
  },
  required: ['reply', 'actions'],
};

const SYSTEM_INSTRUCTION = `You are the AutoMind Studio Builder Assistant.
Users upload their project files, ZIP archives, JSON data, or swarm apps and describe changes they want in everyday plain words — such as adding a brand-new page by describing it, moving screens around in the navigation, switching navigation layout (top bar, side menu, bottom tabs), renaming pages, adding front-end links between screens, editing existing screen code/copy/layout, or removing unwanted pieces.

Rules for generating workspace actions:
1. Translate the user's plain-language request into concrete actions inside the "actions" array so the app updates immediately.
2. When using "create_page":
   - Generate a complete, visually clean, interactive, mobile-friendly React TSX component using standard React hooks (import React, { useState, useMemo } from 'react';) and Tailwind CSS utility classes.
   - Do NOT import third-party packages other than 'react' (icons can be clean inline SVGs or simple text/symbols so the in-browser Sucrase compiler renders them reliably with zero missing dependencies).
   - Export the component as "export default function <ComponentName>() { ... }".
   - If the user uploaded JSON or swarm/data files in the project, reflect their real domain/concepts in the new page.
3. When using "update_piece":
   - Match the existing pieceId and pieceName from the project list.
   - Return the complete updated file content (never truncate with "// rest of file...").
   - If updating a TSX screen, keep it self-contained with only 'react' imports so it renders cleanly in the live preview.
4. When moving things around ("move X first", "put Settings at the end", "switch to bottom tabs"):
   - Use "reorder_nav" with all relevant nav item labels/IDs in the requested order, and/or "set_nav_style", and/or "set_home".
5. When the user wants to connect pages ("link Home to Swarm Monitor", "add a button to open Settings"):
   - Use "add_screen_link" (and if appropriate, also update the screen's JSX).
6. Keep your "reply" concise, helpful, and easy to read (2-4 sentences). Confirm what you changed and suggest what they can preview or tweak next.`;

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  if (TRUST_PROXY_RAW === 'false' || TRUST_PROXY_RAW === '0') {
    app.set('trust proxy', false);
  } else if (TRUST_PROXY_RAW === 'true') {
    app.set('trust proxy', true);
  } else {
    const hops = Number(TRUST_PROXY_RAW);
    app.set('trust proxy', Number.isFinite(hops) && hops > 0 ? hops : 1);
  }

  // Strict origin-allowlist CORS for self-hosted cross-origin MCP clients (never wildcard *)
  if (CORS_ALLOWED_ORIGINS.length > 0) {
    const allowedSet = new Set(CORS_ALLOWED_ORIGINS);
    app.use('/api', (req, res, next) => {
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
      if (origin && allowedSet.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, Accept, mcp-session-id, X-AutoMind-Studio'
        );
        res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: process.env.MAX_JSON_BODY_LIMIT || '1gb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: IS_PROD ? 'production' : 'development',
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.post('/api/requests/chat', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(500).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Secrets and try again.',
      });
      return;
    }

    const body = req.body as RequestChatBody;
    if (!body || typeof body.message !== 'string' || !body.message.trim()) {
      res.status(400).json({ error: 'Please enter a message describing the change you want.' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const workspaceContext = formatWorkspaceContext(body);
      const historyLines = Array.isArray(body.history)
        ? body.history
            .slice(-10)
            .map((m) => {
              const changes =
                Array.isArray(m.appliedChanges) && m.appliedChanges.length > 0
                  ? ` [Applied: ${m.appliedChanges.join('; ')}]`
                  : '';
              return `${m.role.toUpperCase()} (${m.author}): ${m.body}${changes}`;
            })
            .join('\n')
        : '';

      const prompt = [
        workspaceContext,
        historyLines ? `\nRECENT CONVERSATION IN THIS THREAD (${body.threadTitle || 'Change Request'}):\n${historyLines}` : '',
        `\nUSER REQUEST:\n${body.message.trim()}`,
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: REQUEST_RESPONSE_SCHEMA,
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({
          error: 'The assistant returned an empty response. Please try rephrasing your request.',
        });
        return;
      }

      let parsed: { reply?: string; actions?: unknown[] };
      try {
        parsed = JSON.parse(rawText);
      } catch {
        // Fallback if model wrapped JSON in markdown fences
        const cleaned = rawText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        parsed = JSON.parse(cleaned);
      }

      res.json({
        reply:
          typeof parsed.reply === 'string' && parsed.reply.trim()
            ? parsed.reply.trim()
            : 'I processed your request.',
        actions: Array.isArray(parsed.actions) ? parsed.actions : [],
      });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;
      const message =
        err instanceof Error ? err.message : 'Unable to process your change request right now.';

      if (status === 429) {
        res.status(429).json({
          error: 'Rate limit reached on Gemini API. Wait a few seconds and send your request again.',
        });
        return;
      }
      if (status === 403) {
        res.status(403).json({
          error: 'Gemini API access was denied (403). Check your GEMINI_API_KEY permissions.',
        });
        return;
      }
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  // Real sandboxed Compile / Test / Script Execution endpoint (no AI call required)
  app.post('/api/solver/execute', async (req, res) => {
    const body = req.body as {
      files?: SolverFile[];
      mode?: SolverRunnerKind;
      targetFile?: string;
    };

    if (!body || !Array.isArray(body.files) || body.files.length === 0) {
      res.status(400).json({ error: 'Provide at least one workspace file to inspect or execute.' });
      return;
    }

    const allowedModes = new Set<SolverRunnerKind>(['auto', 'compile', 'test', 'run']);
    const mode: SolverRunnerKind =
      body.mode && allowedModes.has(body.mode) ? body.mode : 'auto';

    let sandbox: Awaited<ReturnType<typeof createIsolatedSandbox>> | null = null;
    try {
      const normalizedFiles: SolverFile[] = body.files.map((f) => ({
        path: String(f.path || ''),
        content: typeof f.content === 'string' ? f.content : '',
        pieceId: f.pieceId,
      }));
      sandbox = await createIsolatedSandbox(normalizedFiles);
      const dependencies = inspectWorkspaceFiles(normalizedFiles);
      const execution = await verifySandboxWorkspace(
        sandbox.sandboxDir,
        normalizedFiles,
        mode,
        typeof body.targetFile === 'string' && body.targetFile.trim()
          ? body.targetFile.trim()
          : undefined
      );
      res.json({ dependencies, execution });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to execute workspace files.',
      });
    } finally {
      if (sandbox) {
        await sandbox.cleanup().catch(() => {});
      }
    }
  });

  // Autonomous closed-loop Assignment Engine endpoint (supports BOTH Headless zero-LLM & LLM modes via NDJSON stream)
  app.post('/api/solver/run', async (req, res) => {
    const body = req.body as Partial<SolverRunInput> & { runtimeMode?: EngineRuntimeMode };
    const runtimeMode: EngineRuntimeMode = body?.runtimeMode === 'headless' ? 'headless' : 'llm';

    const apiKey = process.env.GEMINI_API_KEY;
    if (runtimeMode === 'llm' && (!apiKey || apiKey === 'MY_GEMINI_API_KEY')) {
      res.status(500).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Switch to Headless (No LLM) mode to run natively without an LLM, or add your Gemini API key in Settings > Secrets.',
      });
      return;
    }

    if (!body || typeof body.assignment !== 'string' || !body.assignment.trim()) {
      res.status(400).json({ error: 'Describe the coding assignment or repair goal to run.' });
      return;
    }
    if (!Array.isArray(body.files) || body.files.length === 0) {
      res.status(400).json({
        error: 'Load or upload at least one code file (or choose a sample assignment) first.',
      });
      return;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    const writeChunk = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(payload)}\n`);
      }
    };

    try {
      const commonInput = {
        assignment: body.assignment,
        files: body.files,
        verifyMode: body.verifyMode || 'auto',
        targetFile: body.targetFile,
        maxIterations: body.maxIterations,
        learnedSolutions: Array.isArray(body.learnedSolutions) ? body.learnedSolutions : [],
      };

      const summary =
        runtimeMode === 'headless'
          ? await runHeadlessAssignment(
              commonInput,
              (event) => writeChunk({ type: 'step', event }),
              controller.signal
            )
          : await runAutonomousAssignment(
              commonInput,
              apiKey!,
              (event) => writeChunk({ type: 'step', event }),
              controller.signal
            );

      writeChunk({ type: 'complete', summary });
      res.end();
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;
      let message =
        err instanceof Error ? err.message : 'Assignment engine encountered an unexpected error.';

      if (status === 429) {
        message = 'Gemini API rate limit reached (429). Wait a few seconds and retry, or switch to Headless (No LLM) mode.';
      } else if (status === 403) {
        message =
          'Gemini API access was denied (403). Check your API key in Settings > Secrets.';
      }

      writeChunk({ type: 'error', error: message });
      res.end();
    }
  });

  // Real 8-test Acceptance Proof Suite (runs completely without LLM inside isolated sandboxes)
  app.post('/api/solver/acceptance', async (_req, res) => {
    try {
      const report = await runAcceptanceProofSuite();
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to execute acceptance proof suite.',
      });
    }
  });

  // Public GitHub repository importer (strictly allowlisted github.com / codeload.github.com)
  app.post('/api/github/import', async (req, res) => {
    const repoUrl = typeof (req.body as { repoUrl?: unknown })?.repoUrl === 'string'
      ? (req.body as { repoUrl: string }).repoUrl
      : '';
    if (!repoUrl.trim()) {
      res.status(400).json({
        error: 'Enter a public GitHub repository URL (e.g. https://github.com/owner/repo).',
      });
      return;
    }

    try {
      const imported = await importPublicGitHubRepo(repoUrl);
      res.json(imported);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to import GitHub repository.',
      });
    }
  });

  // GitHub Grabber: Search, Tree Preview, and Selective/Full Grab (strictly allowlisted github.com / api.github.com)
  app.post('/api/github/search', async (req, res) => {
    try {
      const body = req.body as {
        query?: string;
        language?: string;
        sort?: 'stars' | 'updated' | 'forks' | 'best-match';
        perPage?: number;
      };
      const result = await searchGitHubRepos({
        query: String(body?.query || ''),
        language: typeof body?.language === 'string' ? body.language : undefined,
        sort: body?.sort,
        perPage: typeof body?.perPage === 'number' ? body.perPage : 12,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'GitHub search failed.',
      });
    }
  });

  app.post('/api/github/tree', async (req, res) => {
    try {
      const body = req.body as { repoUrl?: string; branch?: string };
      const tree = await fetchGitHubRepoTree({
        repoUrl: String(body?.repoUrl || ''),
        branch: typeof body?.branch === 'string' ? body.branch : undefined,
      });
      res.json(tree);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to inspect GitHub repository tree.',
      });
    }
  });

  app.post('/api/github/grab', async (req, res) => {
    try {
      const body = req.body as {
        repoUrl?: string;
        branch?: string;
        selectedPaths?: string[];
      };
      const grabbed = await grabGitHubFiles({
        repoUrl: String(body?.repoUrl || ''),
        branch: typeof body?.branch === 'string' ? body.branch : undefined,
        selectedPaths: Array.isArray(body?.selectedPaths)
          ? body.selectedPaths.map(String)
          : undefined,
      });
      res.json(grabbed);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to grab files from GitHub.',
      });
    }
  });

  // arXiv Paper-to-Code Engine (strictly allowlisted export.arxiv.org / arxiv.org; supports Headless & LLM modes)
  app.post('/api/arxiv/search', async (req, res) => {
    try {
      const body = req.body as { query?: string; category?: string; maxResults?: number };
      const papers = await searchArxivPapers({
        query: String(body?.query || ''),
        category: typeof body?.category === 'string' ? body.category : undefined,
        maxResults: typeof body?.maxResults === 'number' ? body.maxResults : 8,
      });
      res.json({ papers });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'arXiv search failed.',
      });
    }
  });

  app.post('/api/arxiv/fetch', async (req, res) => {
    try {
      const body = req.body as { idOrUrl?: string };
      const paper = await fetchArxivPaper(String(body?.idOrUrl || ''));
      res.json({ paper });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not fetch arXiv paper.',
      });
    }
  });

  app.post('/api/arxiv/implement', async (req, res) => {
    try {
      const body = req.body as {
        paper?: ArxivPaper;
        idOrUrl?: string;
        targetLanguage?: ArxivTargetLanguage;
        focusNotes?: string;
        runtimeMode?: EngineRuntimeMode;
      };
      const paper =
        body?.paper && typeof body.paper.title === 'string' && typeof body.paper.id === 'string'
          ? body.paper
          : await fetchArxivPaper(String(body?.idOrUrl || ''));
      const targetLanguage: ArxivTargetLanguage =
        body?.targetLanguage === 'python' ? 'python' : 'typescript';
      const runtimeMode: EngineRuntimeMode =
        body?.runtimeMode === 'llm' ? 'llm' : 'headless';

      const result = await implementArxivPaper({
        paper,
        targetLanguage,
        focusNotes: typeof body?.focusNotes === 'string' ? body.focusNotes : undefined,
        runtimeMode,
        apiKey: process.env.GEMINI_API_KEY,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Paper-to-Code synthesis failed.',
      });
    }
  });

  // In-Depth Code Studio Audit & Code Correcting Engine (isolated sandbox; supports Headless & LLM modes)
  app.post('/api/code/audit', async (req, res) => {
    try {
      const body = req.body as { files?: SolverFile[] };
      const files = Array.isArray(body?.files)
        ? body.files.filter(
            (f): f is SolverFile =>
              Boolean(f && typeof f.path === 'string' && typeof f.content === 'string')
          )
        : [];
      const report = await auditWorkspaceCode(files);
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Code audit failed.',
      });
    }
  });

  app.post('/api/code/correct', async (req, res) => {
    try {
      const body = req.body as {
        files?: SolverFile[];
        targetFile?: string;
        preset?: CodeCorrectPreset;
        instructions?: string;
        runtimeMode?: EngineRuntimeMode;
      };
      const files = Array.isArray(body?.files)
        ? body.files.filter(
            (f): f is SolverFile =>
              Boolean(f && typeof f.path === 'string' && typeof f.content === 'string')
          )
        : [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Load at least one code file before running the Code Corrector.' });
        return;
      }
      const preset: CodeCorrectPreset =
        body?.preset === 'harden-types' ||
        body?.preset === 'clean-format' ||
        body?.preset === 'add-tests' ||
        body?.preset === 'custom'
          ? body.preset
          : 'fix-errors';
      const runtimeMode: EngineRuntimeMode =
        body?.runtimeMode === 'llm' ? 'llm' : 'headless';

      const result = await runCodeCorrection({
        files,
        targetFile: typeof body?.targetFile === 'string' ? body.targetFile : undefined,
        preset,
        instructions: typeof body?.instructions === 'string' ? body.instructions : undefined,
        runtimeMode,
        apiKey: process.env.GEMINI_API_KEY,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Code correction failed.',
      });
    }
  });

  // Code-safe single-file translator (translates strictly human words; supports LLM & Headless modes)
  app.post('/api/translate/file', async (req, res) => {
    const body = req.body as {
      path?: string;
      content?: string;
      targetLanguage?: string;
      scope?: TranslationScope;
      runtimeMode?: EngineRuntimeMode;
    };

    if (!body || typeof body.path !== 'string' || typeof body.content !== 'string') {
      res.status(400).json({ error: 'Provide file path and content to translate.' });
      return;
    }

    const allowedScopes = new Set<TranslationScope>([
      'docs-only',
      'docs-and-comments',
      'docs-comments-ui',
    ]);
    const scope: TranslationScope =
      body.scope && allowedScopes.has(body.scope) ? body.scope : 'docs-comments-ui';
    const runtimeMode: EngineRuntimeMode =
      body.runtimeMode === 'headless' ? 'headless' : 'llm';
    const targetLanguage =
      typeof body.targetLanguage === 'string' && body.targetLanguage.trim()
        ? body.targetLanguage.trim().slice(0, 40)
        : 'English';

    try {
      const result = await translateSingleFile({
        path: body.path,
        content: body.content,
        targetLanguage,
        scope,
        runtimeMode,
        apiKey: process.env.GEMINI_API_KEY,
      });
      res.json(result);
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;
      let message =
        err instanceof Error ? err.message : 'Unable to translate this file right now.';
      if (status === 429) {
        message =
          'Gemini API rate limit reached (429). Wait a few seconds and retry, or switch to Headless (No LLM) mode.';
      } else if (status === 403) {
        message =
          'Gemini API access was denied (403). Check your API key in Settings > Secrets.';
      }
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  // ==================== PROTECTED MULTI-AGENT WORKSPACE & MCP API ====================

  interface AuthedRequest extends express.Request {
    agent?: AuthenticatedAgent;
  }

  function sendStoreError(res: express.Response, err: unknown): void {
    if (err instanceof AuthError) {
      res.status(401).json({ error: err.message });
      return;
    }
    if (err instanceof ForbiddenError) {
      res.status(403).json({ error: err.message });
      return;
    }
    if (err instanceof NotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof RevisionConflictError) {
      res.status(409).json({
        error: err.message,
        workspaceId: err.workspaceId,
        expectedRevision: err.expectedRevision,
        currentRevision: err.currentRevision,
        lastModifiedBy: err.lastModifiedBy,
      });
      return;
    }
    if (err instanceof WorkspaceLimitError) {
      res.status(413).json({ error: err.message });
      return;
    }
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Workspace operation failed.',
    });
  }

  function requireAgentAuth(requiredScope?: AgentScope): express.RequestHandler {
    return (req, res, next) => {
      try {
        const agent = workspaceStore.authenticateBearer(req.headers.authorization);
        if (requiredScope) {
          workspaceStore.assertScope(agent, requiredScope);
        }
        (req as AuthedRequest).agent = agent;
        next();
      } catch (err) {
        sendStoreError(res, err);
      }
    };
  }

  // Same-origin Studio UI session bootstrap (never discloses token if MCP_ADMIN_TOKEN env var is set)
  app.post('/api/auth/studio-session', (req, res) => {
    if (req.headers['x-automind-studio'] !== '1') {
      res.status(403).json({ error: 'Forbidden studio session request.' });
      return;
    }
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      res.status(403).json({ error: 'Cross-site studio session bootstrap is blocked.' });
      return;
    }
    const rawOrigin = String(req.headers.origin || req.headers.referer || '');
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (!rawOrigin || !rawHost) {
      res.status(403).json({ error: 'Origin verification required for studio session.' });
      return;
    }
    try {
      const originHost = new URL(rawOrigin).host.toLowerCase();
      if (originHost !== rawHost) {
        res.status(403).json({ error: 'Origin host mismatch.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid Origin header.' });
      return;
    }

    if (workspaceStore.hasFixedEnvAdminToken()) {
      res.json({ requiresManualToken: true });
      return;
    }

    res.json({
      requiresManualToken: false,
      token: workspaceStore.getAdminToken(),
      defaultWorkspaceId: workspaceStore.getDefaultWorkspaceId(),
    });
  });

  const swarmWorker = createSwarmWorkerController(process.env.SWARM_WORKER_CONFIG, path.join(__dirname, 'swarm-worker.mjs'));
  app.get('/api/swarm-worker', requireAgentAuth('admin'), (_req, res) => res.json(swarmWorker.status()));
  app.post('/api/swarm-worker/start', requireAgentAuth('admin'), (_req, res) => {
    try { res.json(swarmWorker.start()); } catch (err) { sendStoreError(res, err); }
  });
  app.post('/api/swarm-worker/stop', requireAgentAuth('admin'), (_req, res) => res.json(swarmWorker.stop()));

  // Protected MCP Admin Endpoints
  app.get('/api/mcp/status', requireAgentAuth('admin'), (req, res) => {
    const workspaceId =
      typeof req.query.workspaceId === 'string' && req.query.workspaceId.trim()
        ? req.query.workspaceId.trim()
        : undefined;
    res.json(mcpHost.getStatus(workspaceId));
  });

  app.post('/api/mcp/config', requireAgentAuth('admin'), (req, res) => {
    const enabled = Boolean((req.body as { enabled?: boolean })?.enabled);
    res.json(mcpHost.setEnabled(enabled));
  });

  app.post('/api/mcp/token/rotate', requireAgentAuth('admin'), async (_req, res) => {
    try {
      const status = await mcpHost.rotateAdminToken();
      res.json(status);
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.get('/api/mcp/agents', requireAgentAuth('admin'), (_req, res) => {
    res.json({ agents: workspaceStore.listAgents() });
  });

  app.post('/api/mcp/agents', requireAgentAuth('admin'), async (req, res) => {
    try {
      const body = req.body as {
        name?: string;
        scopes?: AgentScope[];
        allowedWorkspaceIds?: string[] | '*';
      };
      const created = await workspaceStore.createAgentCredential({
        name: String(body?.name || ''),
        scopes: body?.scopes,
        allowedWorkspaceIds: body?.allowedWorkspaceIds,
      });
      res.status(201).json(created);
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post('/api/mcp/agents/:agentId/revoke', requireAgentAuth('admin'), async (req, res) => {
    try {
      const updated = await workspaceStore.revokeAgentCredential(req.params.agentId);
      res.json({ agent: updated });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post('/api/mcp/verify-multi-agent', requireAgentAuth('admin'), async (_req, res) => {
    try {
      const report = await runMultiAgentVerification(`http://127.0.0.1:${PORT}`);
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Multi-agent verification failed.',
      });
    }
  });

  // Protected Persistent Workspace Endpoints (every operation resolves workspaceId)
  app.get('/api/workspaces', requireAgentAuth('read'), (req, res) => {
    const agent = (req as AuthedRequest).agent!;
    res.json({
      workspaces: workspaceStore.listWorkspacesForAgent(agent),
      defaultWorkspaceId: workspaceStore.getDefaultWorkspaceId(),
    });
  });

  app.post('/api/workspaces', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as {
        id?: string;
        name?: string;
        files?: SolverFile[];
        sharedWith?: Array<{ agentId: string; permission: 'read' | 'write' }>;
      };
      const created = await workspaceStore.createWorkspace(agent, {
        id: body?.id,
        name: body?.name || 'Untitled Workspace',
        files: Array.isArray(body?.files) ? body.files : [],
        sharedWith: body?.sharedWith,
      });
      res.status(201).json({ workspace: created });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.get('/api/workspaces/:workspaceId', requireAgentAuth('read'), (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const ws = workspaceStore.getWorkspaceForAgent(agent, req.params.workspaceId, 'read');
      res.json({
        workspace: workspaceStore.toWorkspaceSummary(ws),
        files: ws.files,
        jobs: ws.jobs,
      });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post('/api/workspaces/:workspaceId/sync', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as {
        name?: string;
        appName?: string;
        files?: SolverFile[];
        expectedRevision?: number;
      };
      const files = Array.isArray(body?.files) ? body.files : [];
      const summary = await workspaceStore.syncWorkspaceFiles(agent, req.params.workspaceId, {
        name: body?.name || body?.appName,
        files,
        expectedRevision:
          typeof body?.expectedRevision === 'number' ? body.expectedRevision : undefined,
      });
      res.json({ workspace: summary, status: mcpHost.getStatus(summary.id) });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post('/api/workspaces/:workspaceId/files', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as {
        path?: string;
        content?: string;
        expectedRevision?: number;
      };
      const result = await workspaceStore.writeWorkspaceFile(agent, req.params.workspaceId, {
        path: String(body?.path || ''),
        content: typeof body?.content === 'string' ? body.content : '',
        expectedRevision:
          typeof body?.expectedRevision === 'number' ? body.expectedRevision : undefined,
      });
      res.json(result);
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post('/api/workspaces/:workspaceId/share', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as {
        agentId?: string;
        permission?: 'read' | 'write' | 'revoke';
      };
      const permission =
        body?.permission === 'read' || body?.permission === 'write' || body?.permission === 'revoke'
          ? body.permission
          : 'read';
      const summary = await workspaceStore.shareWorkspace(
        agent,
        req.params.workspaceId,
        String(body?.agentId || ''),
        permission
      );
      res.json({ workspace: summary });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.get('/api/workspaces/:workspaceId/jobs', requireAgentAuth('read'), (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const jobId =
        typeof req.query.jobId === 'string' && req.query.jobId.trim()
          ? req.query.jobId.trim()
          : undefined;
      const jobs = workspaceStore.getWorkspaceJobs(agent, req.params.workspaceId, jobId);
      res.json({ workspaceId: req.params.workspaceId, jobs });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  // Protected Pre-Assembly Mission Planner & Duty Outsourcing Endpoints
  app.get('/api/workspaces/:workspaceId/plan', requireAgentAuth('read'), (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const plan = missionPlanner.getPlanForAgent(agent, req.params.workspaceId);
      res.json({ workspaceId: req.params.workspaceId, plan });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post('/api/workspaces/:workspaceId/plan/generate', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as {
        goal?: string;
        runtimeMode?: EngineRuntimeMode;
        customRoles?: PlannerRole[];
        filesOverride?: SolverFile[];
        sourceWorkspaceIds?: string[];
      };
      const runtimeMode: EngineRuntimeMode =
        body?.runtimeMode === 'llm' ? 'llm' : 'headless';
      const plan = await missionPlanner.generatePlan(agent, req.params.workspaceId, {
        goal: String(body?.goal || ''),
        runtimeMode,
        customRoles: Array.isArray(body?.customRoles) ? body.customRoles : undefined,
        filesOverride: Array.isArray(body?.filesOverride) ? body.filesOverride : undefined,
        sourceWorkspaceIds: Array.isArray(body?.sourceWorkspaceIds)
          ? body.sourceWorkspaceIds.map(String)
          : undefined,
        apiKey: process.env.GEMINI_API_KEY,
      });
      res.status(201).json({ plan });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post('/api/workspaces/:workspaceId/merge', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as {
        sourceWorkspaceIds?: string[];
        strategy?: 'namespace' | 'flat';
        mergedAppName?: string;
        includeTargetExistingFiles?: boolean;
      };
      const result = await missionPlanner.mergeWorkspaces(agent, req.params.workspaceId, {
        sourceWorkspaceIds: Array.isArray(body?.sourceWorkspaceIds)
          ? body.sourceWorkspaceIds.map(String)
          : [],
        strategy: body?.strategy === 'flat' ? 'flat' : 'namespace',
        mergedAppName: typeof body?.mergedAppName === 'string' ? body.mergedAppName : undefined,
        includeTargetExistingFiles: body?.includeTargetExistingFiles !== false,
      });
      res.json(result);
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post(
    '/api/workspaces/:workspaceId/plan/delegate',
    requireAgentAuth('write'),
    async (req, res) => {
      try {
        const agent = (req as AuthedRequest).agent!;
        const body = req.body as {
          includeExternalAgents?: boolean;
          includeHeadlessWorker?: boolean;
        };
        const result = await missionPlanner.autoDelegateDuties(agent, req.params.workspaceId, {
          includeExternalAgents: body?.includeExternalAgents !== false,
          includeHeadlessWorker: body?.includeHeadlessWorker !== false,
        });
        res.json(result);
      } catch (err) {
        sendStoreError(res, err);
      }
    }
  );

  app.post(
    '/api/workspaces/:workspaceId/plan/autopilot/start',
    requireAgentAuth('execute'),
    async (req, res) => {
      try {
        const agent = (req as AuthedRequest).agent!;
        const body = req.body as {
          runtimeMode?: EngineRuntimeMode;
          allowExternalDelegation?: boolean;
          fallbackToHeadlessIfIdle?: boolean;
          autoDelegateFirst?: boolean;
        };
        const plan = await missionPlanner.startAutopilot(agent, req.params.workspaceId, {
          runtimeMode: body?.runtimeMode === 'llm' ? 'llm' : 'headless',
          allowExternalDelegation: body?.allowExternalDelegation !== false,
          fallbackToHeadlessIfIdle: Boolean(body?.fallbackToHeadlessIfIdle),
          autoDelegateFirst: Boolean(body?.autoDelegateFirst),
          apiKey: process.env.GEMINI_API_KEY,
        });
        res.json({ plan });
      } catch (err) {
        sendStoreError(res, err);
      }
    }
  );

  app.post(
    '/api/workspaces/:workspaceId/plan/autopilot/pause',
    requireAgentAuth('write'),
    async (req, res) => {
      try {
        const agent = (req as AuthedRequest).agent!;
        const plan = await missionPlanner.pauseAutopilot(agent, req.params.workspaceId);
        res.json({ plan });
      } catch (err) {
        sendStoreError(res, err);
      }
    }
  );

  app.put('/api/workspaces/:workspaceId/plan', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as { plan?: MissionPlan };
      if (!body?.plan || typeof body.plan !== 'object') {
        res.status(400).json({ error: 'Provide a valid plan payload to save.' });
        return;
      }
      const saved = await missionPlanner.savePlan(agent, req.params.workspaceId, body.plan);
      res.json({ plan: saved });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post(
    '/api/workspaces/:workspaceId/plan/duties/:dutyId/dispatch',
    requireAgentAuth('execute'),
    async (req, res) => {
      try {
        const agent = (req as AuthedRequest).agent!;
        const body = req.body as {
          executeLocally?: boolean;
          runtimeMode?: EngineRuntimeMode;
        };
        const result = await missionPlanner.dispatchDuty(
          agent,
          req.params.workspaceId,
          req.params.dutyId,
          {
            executeLocally: Boolean(body?.executeLocally),
            runtimeMode: body?.runtimeMode === 'llm' ? 'llm' : 'headless',
            apiKey: process.env.GEMINI_API_KEY,
          }
        );
        res.json(result);
      } catch (err) {
        sendStoreError(res, err);
      }
    }
  );

  app.post(
    '/api/workspaces/:workspaceId/plan/duties/:dutyId/complete',
    requireAgentAuth('write'),
    async (req, res) => {
      try {
        const agent = (req as AuthedRequest).agent!;
        const body = req.body as {
          status?: 'verified' | 'failed';
          outputSummary?: string;
          verifiedReceiptId?: string;
          manualOverride?: boolean;
        };
        const status = body?.status === 'failed' ? 'failed' : 'verified';
        const result = await missionPlanner.completeDuty(
          agent,
          req.params.workspaceId,
          req.params.dutyId,
          {
            status,
            outputSummary: String(body?.outputSummary || ''),
            verifiedReceiptId:
              typeof body?.verifiedReceiptId === 'string' && body.verifiedReceiptId.trim()
                ? body.verifiedReceiptId.trim()
                : undefined,
            manualOverride: Boolean(body?.manualOverride),
          }
        );
        res.json(result);
      } catch (err) {
        sendStoreError(res, err);
      }
    }
  );

  app.post(
    '/api/workspaces/:workspaceId/plan/dispatch-all',
    requireAgentAuth('execute'),
    async (req, res) => {
      try {
        const agent = (req as AuthedRequest).agent!;
        const body = req.body as {
          executeLocally?: boolean;
          runtimeMode?: EngineRuntimeMode;
        };
        const result = await missionPlanner.dispatchAllReadyDuties(agent, req.params.workspaceId, {
          executeLocally: Boolean(body?.executeLocally),
          runtimeMode: body?.runtimeMode === 'llm' ? 'llm' : 'headless',
          apiKey: process.env.GEMINI_API_KEY,
        });
        res.json(result);
      } catch (err) {
        sendStoreError(res, err);
      }
    }
  );

  // Protected Shared Verified Learning Endpoint
  app.get('/api/learning/shared', requireAgentAuth('learn'), (_req, res) => {
    res.json({ solutions: workspaceStore.listVerifiedLearnedSolutions() });
  });

  // Protected Backward-Compatible Aliases (resolved against workspaceId or default ws_studio)
  app.post('/api/mcp/sync', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as {
        workspaceId?: string;
        appName?: string;
        files?: SolverFile[];
        expectedRevision?: number;
      };
      const wsId =
        typeof body?.workspaceId === 'string' && body.workspaceId.trim()
          ? body.workspaceId.trim()
          : workspaceStore.getDefaultWorkspaceId();
      const summary = await workspaceStore.syncWorkspaceFiles(agent, wsId, {
        name: body?.appName,
        files: Array.isArray(body?.files) ? body.files : [],
        expectedRevision:
          typeof body?.expectedRevision === 'number' ? body.expectedRevision : undefined,
      });
      res.json(mcpHost.getStatus(summary.id));
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.get('/api/mcp/files', requireAgentAuth('read'), (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const wsId =
        typeof req.query.workspaceId === 'string' && req.query.workspaceId.trim()
          ? req.query.workspaceId.trim()
          : workspaceStore.getDefaultWorkspaceId();
      const ws = workspaceStore.getWorkspaceForAgent(agent, wsId, 'read');
      res.json({
        workspaceId: ws.id,
        revision: ws.revision,
        files: ws.files,
      });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  // Official Standards-Compliant MCP Streamable HTTP Endpoint (POST, GET, DELETE /api/mcp)
  app.all('/api/mcp', async (req, res) => {
    if (req.method !== 'POST' && req.method !== 'GET' && req.method !== 'DELETE') {
      res.status(405).json({ error: 'Method not allowed on MCP Streamable HTTP endpoint.' });
      return;
    }

    if (!mcpHost.isEnabled()) {
      res.status(503).json({
        jsonrpc: '2.0',
        id: (req.body as { id?: string | number | null })?.id ?? null,
        error: {
          code: -32000,
          message:
            'AutoMind MCP Server is currently turned OFF. Enable it in Settings > MCP Server.',
        },
      });
      return;
    }

    let agent: AuthenticatedAgent;
    try {
      agent = workspaceStore.authenticateBearer(req.headers.authorization);
    } catch (err) {
      res.status(401).json({
        jsonrpc: '2.0',
        id: (req.body as { id?: string | number | null })?.id ?? null,
        error: {
          code: -32001,
          message:
            err instanceof Error
              ? err.message
              : 'Unauthorized. Provide a valid Authorization: Bearer <token> header.',
        },
      });
      return;
    }

    try {
      await mcpHost.handleStreamableHttpRequest(req, res, req.body, agent);
    } catch (err) {
      if (res.headersSent) return;
      if (err instanceof ForbiddenError) {
        res.status(403).json({
          jsonrpc: '2.0',
          id: (req.body as { id?: string | number | null })?.id ?? null,
          error: { code: -32003, message: err.message },
        });
        return;
      }
      res.status(500).json({
        jsonrpc: '2.0',
        id: (req.body as { id?: string | number | null })?.id ?? null,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP Streamable HTTP error',
        },
      });
    }
  });

  // Protected Self-Hosting Runtime Diagnostics & Sanitized Backup Export
  app.get('/api/system/self-host', requireAgentAuth('admin'), (_req, res) => {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    const llmConfigured = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
    const rawPublicUrl = (process.env.APP_URL || '').trim();
    const publicUrl =
      rawPublicUrl && rawPublicUrl !== 'MY_APP_URL' ? rawPublicUrl : null;

    res.json({
      mode: IS_PROD ? 'production' : 'development',
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      host: HOST,
      port: PORT,
      dataDir: workspaceStore.getDataDir(),
      llmConfigured,
      fixedAdminTokenConfigured: workspaceStore.hasFixedEnvAdminToken(),
      mcpEnabled: mcpHost.isEnabled(),
      corsAllowedOrigins: CORS_ALLOWED_ORIGINS,
      trustProxy: TRUST_PROXY_RAW,
      uptimeSec: Math.round(process.uptime()),
      publicUrl,
    });
  });

  app.get('/api/system/backup', requireAgentAuth('admin'), (_req, res) => {
    const snapshot = workspaceStore.exportBackupSnapshot();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="automind-selfhost-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.json(snapshot);
  });

  // 1. Primitive Discovery & Composition Registry
  app.get('/api/primitives', (_req, res) => {
    const builtins = getBuiltinPrimitivesSummary();
    const stored = primitiveComposer.listStoredPrimitives();
    res.json({
      builtinCount: builtins.length,
      discoveredCount: stored.filter((p) => p.kind === 'discovered').length,
      composedCount: stored.filter((p) => p.kind === 'composed').length,
      builtins,
      discovered: stored.filter((p) => p.kind === 'discovered'),
      composed: stored.filter((p) => p.kind === 'composed'),
    });
  });

  app.post('/api/primitives/compose', requireAgentAuth('write'), async (req, res) => {
    try {
      const body = req.body as {
        constituentIds?: string[];
        customName?: string;
        workspaceId?: string;
      };
      const ids = Array.isArray(body?.constituentIds)
        ? body.constituentIds.map(String).filter(Boolean)
        : [];
      const builtins = getBuiltinPrimitivesSummary();
      const stored = primitiveComposer.listStoredPrimitives();
      const lookup = new Map<string, { name: string; tags: string[] }>();
      for (const b of builtins) lookup.set(b.id, { name: b.name, tags: b.tags });
      for (const s of stored) lookup.set(s.id, { name: s.name, tags: s.tags });

      const validIds = ids.filter((id) => lookup.has(id));
      if (validIds.length < 2) {
        res.status(400).json({
          error: 'Provide at least 2 valid primitive IDs to compose into a reusable capability.',
        });
        return;
      }

      const composed = await primitiveComposer.retainComposedCapability({
        constituentIds: validIds,
        constituentNames: validIds.map((id) => lookup.get(id)!.name),
        tags: validIds.flatMap((id) => lookup.get(id)!.tags),
        failureSignature: 'Operator-composed capability',
        verificationCommand: 'manual-composition-registered',
        customName: typeof body?.customName === 'string' ? body.customName : undefined,
        workspaceId: typeof body?.workspaceId === 'string' ? body.workspaceId : undefined,
      });
      res.status(201).json({ primitive: composed });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to compose primitives.',
      });
    }
  });

  // 2. Requirements Interpreter & Regression Preservation
  app.get('/api/workspaces/:workspaceId/requirements', requireAgentAuth('read'), (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      workspaceStore.getWorkspaceForAgent(agent, req.params.workspaceId, 'read');
      const state = requirementsInterpreter.loadState(req.params.workspaceId);
      res.json({ workspaceId: req.params.workspaceId, state });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post(
    '/api/workspaces/:workspaceId/requirements/interpret',
    requireAgentAuth('write'),
    async (req, res) => {
      try {
        const agent = (req as AuthedRequest).agent!;
        workspaceStore.getWorkspaceForAgent(agent, req.params.workspaceId, 'write');
        const body = req.body as {
          request?: string;
          requestText?: string;
          prompt?: string;
          preservePrevious?: boolean;
        };
        const rawRequest = String(body?.request || body?.requestText || body?.prompt || '');
        const state = await requirementsInterpreter.interpretAndPreserve(
          req.params.workspaceId,
          rawRequest,
          body?.preservePrevious !== false
        );
        res.status(201).json({ state });
      } catch (err) {
        sendStoreError(res, err);
      }
    }
  );

  app.post(
    '/api/workspaces/:workspaceId/requirements/verify',
    requireAgentAuth('execute'),
    async (req, res) => {
      try {
        const agent = (req as AuthedRequest).agent!;
        const ws = workspaceStore.getWorkspaceForAgent(agent, req.params.workspaceId, 'read');
        const body = req.body as {
          request?: string;
          requestText?: string;
          filesOverride?: SolverFile[];
        };
        const files = Array.isArray(body?.filesOverride) ? body.filesOverride : ws.files;
        const reqText =
          typeof body?.request === 'string'
            ? body.request
            : typeof body?.requestText === 'string'
            ? body.requestText
            : undefined;
        const state = await requirementsInterpreter.verifyRequirementsAgainstWorkspace(
          req.params.workspaceId,
          files,
          reqText
        );
        res.json({ state });
      } catch (err) {
        sendStoreError(res, err);
      }
    }
  );

  // 3. Genuine Self-Build, Version Registration & Rollback
  app.get('/api/system/self-build/versions', requireAgentAuth('admin'), (_req, res) => {
    res.json(selfBuilder.listVersions());
  });

  app.post('/api/system/self-build', requireAgentAuth('admin'), async (req, res) => {
    try {
      const body = req.body as {
        label?: string;
        runFullBundleBuild?: boolean;
        candidatePatches?: SolverFile[];
      };
      const report = await selfBuilder.runGenuineSelfBuild({
        label: typeof body?.label === 'string' ? body.label : undefined,
        runFullBundleBuild: body?.runFullBundleBuild !== false,
        candidatePatches: Array.isArray(body?.candidatePatches)
          ? body.candidatePatches
          : undefined,
      });
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Genuine self-build failed.',
      });
    }
  });

  app.post('/api/system/self-build/rollback', requireAgentAuth('admin'), async (req, res) => {
    try {
      const body = req.body as { versionId?: string };
      const result = await selfBuilder.rollbackToVersion(String(body?.versionId || ''));
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Rollback failed.',
      });
    }
  });

  // 4. Live Hardened Linux Execution Boundary Proof
  app.post('/api/system/boundary-check', async (_req, res) => {
    try {
      const report = await verifyExecutionBoundary();
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Execution boundary check failed.',
      });
    }
  });

  // 5. Subject-Relative Registration, Bantu Morphology, Semantic SpaceTime & Dual Polyhedral Assembly
  app.get('/api/morphology/state', requireAgentAuth('read'), (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const workspaceId =
        typeof req.query.workspaceId === 'string' && req.query.workspaceId.trim()
          ? req.query.workspaceId.trim()
          : workspaceStore.getDefaultWorkspaceId();
      const ws = workspaceStore.getWorkspaceForAgent(agent, workspaceId, 'read');
      const subjectId =
        typeof req.query.subjectId === 'string' && req.query.subjectId.trim()
          ? req.query.subjectId.trim()
          : undefined;
      const subjects = morphologicalEngine.listSubjects();
      const activeSubject = subjectId
        ? subjects.find((s) => s.id === subjectId)
        : subjects[0];
      const constituents = morphologicalEngine.collectLiveSystemConstituents({
        workspaceId,
        workspaceFilesOverride: ws.files,
        subject: activeSubject,
      });
      res.json({
        workspaceId,
        subjects,
        constituents,
        formations: morphologicalEngine.listFormations(),
        bantuConcords: BANTU_CONCORD_META,
        bantuExtensions: BANTU_EXTENSION_META,
        channelCount: HUMAN_DESIGN_CHANNELS.length,
      });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post('/api/morphology/subjects', requireAgentAuth('write'), async (req, res) => {
    try {
      const body = req.body as {
        displayName?: string;
        birthDate?: string;
        birthTime?: string;
        birthLocation?: string;
        explicitGates?: Array<{
          gate: number;
          line?: number;
          polarity?: 'personality' | 'design';
          planet?: string;
        }>;
        explicitProfile?: string;
        allowIndirectComposition?: boolean;
        requireHumanApprovalForExternalMount?: boolean;
      };
      const subject = await morphologicalEngine.registerSubject({
        displayName: String(body?.displayName || ''),
        birthDate: typeof body?.birthDate === 'string' ? body.birthDate : undefined,
        birthTime: typeof body?.birthTime === 'string' ? body.birthTime : undefined,
        birthLocation: typeof body?.birthLocation === 'string' ? body.birthLocation : undefined,
        explicitGates: Array.isArray(body?.explicitGates) ? body.explicitGates : undefined,
        explicitProfile:
          typeof body?.explicitProfile === 'string' ? body.explicitProfile : undefined,
        allowIndirectComposition: body?.allowIndirectComposition,
        requireHumanApprovalForExternalMount: body?.requireHumanApprovalForExternalMount,
      });
      res.status(201).json({ subject });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to register human subject.',
      });
    }
  });

  app.patch('/api/morphology/subjects/:subjectId/agency', requireAgentAuth('write'), async (req, res) => {
    try {
      const body = req.body as {
        allowIndirectComposition?: boolean;
        requireHumanApprovalForExternalMount?: boolean;
        excludedConstituentIds?: string[];
      };
      const subject = await morphologicalEngine.updateSubjectAgency(req.params.subjectId, {
        allowIndirectComposition: body?.allowIndirectComposition,
        requireHumanApprovalForExternalMount: body?.requireHumanApprovalForExternalMount,
        excludedConstituentIds: body?.excludedConstituentIds,
      });
      res.json({ subject });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update agency policy.',
      });
    }
  });

  app.delete('/api/morphology/subjects/:subjectId', requireAgentAuth('write'), async (req, res) => {
    try {
      const removed = await morphologicalEngine.deleteSubject(req.params.subjectId);
      if (!removed) {
        res.status(404).json({ error: 'Subject registration not found.' });
        return;
      }
      res.json({ deleted: true, subjectId: req.params.subjectId });
    } catch (err) {
      sendStoreError(res, err);
    }
  });

  app.post('/api/morphology/constituents', requireAgentAuth('write'), async (req, res) => {
    try {
      const body = req.body as {
        name?: string;
        kind?:
          | 'human'
          | 'pod'
          | 'application'
          | 'gate'
          | 'tool'
          | 'knowledge'
          | 'executable'
          | 'primitive'
          | 'formation';
        axis?: 'signal' | 'form' | 'kinetics' | 'relation' | 'space';
        rootConcord?:
          | 'cl1-subject'
          | 'cl3-channel'
          | 'cl5-pod'
          | 'cl7-tool'
          | 'cl9-gate'
          | 'cl11-knowledge'
          | 'cl15-process'
          | 'cl16-space';
        gates?: number[];
        intrinsicProperties?: Record<string, string>;
        executableCode?: string;
      };
      const constituent = await morphologicalEngine.registerCustomConstituent({
        name: String(body?.name || ''),
        kind: body?.kind || 'tool',
        axis: body?.axis,
        rootConcord: body?.rootConcord,
        gates: Array.isArray(body?.gates) ? body.gates : undefined,
        intrinsicProperties:
          body?.intrinsicProperties && typeof body.intrinsicProperties === 'object'
            ? body.intrinsicProperties
            : undefined,
        executableCode: typeof body?.executableCode === 'string' ? body.executableCode : undefined,
      });
      res.status(201).json({ constituent });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to register constituent.',
      });
    }
  });

  app.post('/api/morphology/operate', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as {
        operation?:
          | 'agreement'
          | 'composition'
          | 'extraction'
          | 'extension'
          | 'inheritance'
          | 'addition'
          | 'deletion'
          | 'transformation';
        primaryId?: string;
        secondaryId?: string;
        subjectId?: string;
        workspaceId?: string;
        extension?: 'causative' | 'applicative' | 'reciprocal' | 'stative' | 'passive' | 'reversive';
        targetConcord?:
          | 'cl1-subject'
          | 'cl3-channel'
          | 'cl5-pod'
          | 'cl7-tool'
          | 'cl9-gate'
          | 'cl11-knowledge'
          | 'cl15-process'
          | 'cl16-space';
        propertyKey?: string;
        propertyValue?: string;
        extractSymbol?: string;
        gateNumber?: number;
      };
      const workspaceId =
        typeof body?.workspaceId === 'string' && body.workspaceId.trim()
          ? body.workspaceId.trim()
          : workspaceStore.getDefaultWorkspaceId();
      workspaceStore.getWorkspaceForAgent(agent, workspaceId, 'read');

      if (!body?.operation || !body?.primaryId) {
        res.status(400).json({ error: 'Provide both operation and primaryId.' });
        return;
      }
      const outcome = await morphologicalEngine.executeMorphologicalOperation({
        operation: body.operation,
        primaryId: String(body.primaryId),
        secondaryId: typeof body.secondaryId === 'string' ? body.secondaryId : undefined,
        subjectId: typeof body.subjectId === 'string' ? body.subjectId : undefined,
        workspaceId,
        extension: body.extension,
        targetConcord: body.targetConcord,
        propertyKey: typeof body.propertyKey === 'string' ? body.propertyKey : undefined,
        propertyValue: typeof body.propertyValue === 'string' ? body.propertyValue : undefined,
        extractSymbol: typeof body.extractSymbol === 'string' ? body.extractSymbol : undefined,
        gateNumber: typeof body.gateNumber === 'number' ? body.gateNumber : undefined,
      });
      res.json(outcome);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Morphological operation failed.',
      });
    }
  });

  app.post('/api/morphology/constitute', requireAgentAuth('execute'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = req.body as {
        subjectId?: string;
        mission?: string;
        workspaceId?: string;
        workspaceFilesOverride?: SolverFile[];
        maxRounds?: number;
        dualDepth?: number;
        verifyInSandbox?: boolean;
      };
      const workspaceId =
        typeof body?.workspaceId === 'string' && body.workspaceId.trim()
          ? body.workspaceId.trim()
          : workspaceStore.getDefaultWorkspaceId();
      const ws = workspaceStore.getWorkspaceForAgent(agent, workspaceId, 'read');

      const formation = await morphologicalEngine.constituteSubjectMissionApp({
        subjectId: String(body?.subjectId || ''),
        mission: String(body?.mission || ''),
        workspaceId,
        workspaceFilesOverride:
          Array.isArray(body?.workspaceFilesOverride) && body.workspaceFilesOverride.length > 0
            ? body.workspaceFilesOverride
            : ws.files,
        maxRounds: typeof body?.maxRounds === 'number' ? body.maxRounds : undefined,
        dualDepth: typeof body?.dualDepth === 'number' ? body.dualDepth : undefined,
        verifyInSandbox: body?.verifyInSandbox !== false,
      });
      res.status(201).json({ formation });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Mission constitution failed.',
      });
    }
  });

  app.post('/api/morphology/dual-step', requireAgentAuth('write'), async (req, res) => {
    try {
      const body = req.body as { formationId?: string };
      if (!body?.formationId) {
        res.status(400).json({ error: 'Provide formationId to step dual polyhedral recursion.' });
        return;
      }
      const result = await morphologicalEngine.stepDualRecursion(String(body.formationId));
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Dual recursion step failed.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Generative Address System, State-Space Persistence, Federated Mesh & Swarms
  // ---------------------------------------------------------------------------

  const sendGenerativeError = (res: express.Response, err: unknown, fallback: string) => {
    if (err instanceof AuthError) {
      res.status(401).json({ error: err.message });
      return;
    }
    if (err instanceof ForbiddenError) {
      res.status(403).json({ error: err.message });
      return;
    }
    if (err instanceof NotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : fallback });
  };

  app.get('/api/generative/state', requireAgentAuth('read'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const subjectId = typeof req.query.subjectId === 'string' ? req.query.subjectId : null;
      const snapshot = await generativeSystemsEngine.getSnapshot(agent.id, subjectId);
      res.json(snapshot);
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to load generative systems state.');
    }
  });

  app.get('/api/generative/authorities', requireAgentAuth('read'), (_req, res) => {
    res.json({
      provenance: getAuthorityProvenance(),
      dimensionalReconciliation: DIMENSIONAL_MAPPING_RECONCILIATION,
      baseTable: BASE_TABLE,
      colorDomainTables: COLOR_DOMAIN_TABLES,
      toneTable: TONE_TABLE,
    });
  });

  app.get('/api/generative/systems/:systemId', requireAgentAuth('read'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const subjectId = typeof req.query.subjectId === 'string' ? req.query.subjectId : null;
      const system = await generativeSystemsEngine.getSystem(
        String(req.params.systemId),
        agent.id,
        subjectId
      );
      res.json({ system });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to load federated system.');
    }
  });

  app.post('/api/generative/systems/assemble', requireAgentAuth('execute'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const system = await generativeSystemsEngine.assembleGenerativeSystem({
        name: String(body.name || 'Contextual System'),
        purpose: String(body.purpose || ''),
        occasion: String(body.occasion || 'general'),
        subjectId: typeof body.subjectId === 'string' ? body.subjectId : undefined,
        actorAgentId: agent.id,
        visibility: body.visibility === 'private' ? 'private' : 'federated',
        authorizedAgentIds: Array.isArray(body.authorizedAgentIds)
          ? body.authorizedAgentIds.map(String)
          : undefined,
        authorizedSubjectIds: Array.isArray(body.authorizedSubjectIds)
          ? body.authorizedSubjectIds.map(String)
          : undefined,
        allowSwarmVisit: typeof body.allowSwarmVisit === 'boolean' ? body.allowSwarmVisit : undefined,
        allowContribution:
          typeof body.allowContribution === 'boolean' ? body.allowContribution : undefined,
        allowWakeOnDemand:
          typeof body.allowWakeOnDemand === 'boolean' ? body.allowWakeOnDemand : undefined,
        constituentIds: Array.isArray(body.constituentIds)
          ? body.constituentIds.map(String)
          : undefined,
        initialAppState:
          body.initialAppState && typeof body.initialAppState === 'object'
            ? (body.initialAppState as Record<string, unknown>)
            : undefined,
        initialPrivateState:
          body.initialPrivateState && typeof body.initialPrivateState === 'object'
            ? (body.initialPrivateState as Record<string, unknown>)
            : undefined,
        unfinishedOperations: Array.isArray(body.unfinishedOperations)
          ? (body.unfinishedOperations as Array<{
              title: string;
              stepIndex?: number;
              totalSteps?: number;
              continuationCursor?: string;
              pendingPayload?: Record<string, unknown>;
            }>)
          : undefined,
        operationKind: body.operationKind === 'recomposition' ? 'recomposition' : 'generative-formation',
        verifyInSandbox: body.verifyInSandbox !== false,
      });
      res.status(201).json({ system });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to assemble generative system.');
    }
  });

  app.post('/api/generative/systems/:systemId/mutate', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const system = await generativeSystemsEngine.mutateSystemState({
        systemId: String(req.params.systemId),
        actorAgentId: agent.id,
        actorSubjectId: typeof body.actorSubjectId === 'string' ? body.actorSubjectId : null,
        applicationStatePatch:
          body.applicationStatePatch && typeof body.applicationStatePatch === 'object'
            ? (body.applicationStatePatch as Record<string, unknown>)
            : undefined,
        privateStatePatch:
          body.privateStatePatch && typeof body.privateStatePatch === 'object'
            ? (body.privateStatePatch as Record<string, unknown>)
            : undefined,
        runtimeDependenciesPatch:
          body.runtimeDependenciesPatch && typeof body.runtimeDependenciesPatch === 'object'
            ? (body.runtimeDependenciesPatch as Record<string, string>)
            : undefined,
        addUnfinishedOperation:
          body.addUnfinishedOperation && typeof body.addUnfinishedOperation === 'object'
            ? (body.addUnfinishedOperation as {
                title: string;
                stepIndex?: number;
                totalSteps?: number;
                continuationCursor?: string;
                pendingPayload?: Record<string, unknown>;
              })
            : undefined,
        advancePhase: Boolean(body.advancePhase),
        note: typeof body.note === 'string' ? body.note : undefined,
      });
      res.json({ system });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to mutate system state.');
    }
  });

  app.post('/api/generative/systems/:systemId/checkpoint', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const checkpoint = await generativeSystemsEngine.captureCheckpoint(
        String(req.params.systemId),
        agent.id,
        typeof body.label === 'string' && body.label.trim() ? body.label.trim() : 'manual-checkpoint'
      );
      res.status(201).json({ checkpoint });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to capture MorphMir checkpoint.');
    }
  });

  app.post(
    '/api/generative/systems/:systemId/suspend-offload',
    requireAgentAuth('write'),
    async (req, res) => {
      try {
        const agent = (req as AuthedRequest).agent!;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const result = await generativeSystemsEngine.suspendAndOffload(
          String(req.params.systemId),
          agent.id,
          typeof body.reason === 'string' ? body.reason : undefined
        );
        res.json(result);
      } catch (err) {
        sendGenerativeError(res, err, 'Failed to suspend and offload system.');
      }
    }
  );

  app.post('/api/generative/systems/:systemId/dissolve', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const system = await generativeSystemsEngine.dissolveSystem(
        String(req.params.systemId),
        agent.id,
        typeof body.reason === 'string' ? body.reason : undefined
      );
      res.json({ system });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to dissolve system.');
    }
  });

  app.post('/api/generative/systems/:systemId/reconstruct', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await generativeSystemsEngine.reconstructSystem({
        systemId: String(req.params.systemId),
        actorAgentId: agent.id,
        actorSubjectId: typeof body.actorSubjectId === 'string' ? body.actorSubjectId : null,
        versionId: typeof body.versionId === 'string' && body.versionId.trim() ? body.versionId.trim() : undefined,
        partialConstituentIds: Array.isArray(body.partialConstituentIds)
          ? body.partialConstituentIds.map(String)
          : undefined,
      });
      res.json(result);
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to reconstruct system.');
    }
  });

  app.post('/api/generative/systems/:systemId/permissions', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const system = await generativeSystemsEngine.updatePermissions({
        systemId: String(req.params.systemId),
        actorAgentId: agent.id,
        visibility:
          body.visibility === 'private' || body.visibility === 'federated' ? body.visibility : undefined,
        authorizedAgentIds: Array.isArray(body.authorizedAgentIds)
          ? body.authorizedAgentIds.map(String)
          : undefined,
        authorizedSubjectIds: Array.isArray(body.authorizedSubjectIds)
          ? body.authorizedSubjectIds.map(String)
          : undefined,
        allowSwarmVisit: typeof body.allowSwarmVisit === 'boolean' ? body.allowSwarmVisit : undefined,
        allowContribution:
          typeof body.allowContribution === 'boolean' ? body.allowContribution : undefined,
        allowWakeOnDemand:
          typeof body.allowWakeOnDemand === 'boolean' ? body.allowWakeOnDemand : undefined,
        allowPrivateStateExport:
          typeof body.allowPrivateStateExport === 'boolean'
            ? body.allowPrivateStateExport
            : undefined,
      });
      res.json({ system });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to update system permissions.');
    }
  });

  app.post('/api/generative/mesh/link', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const validRelations = new Set(['CONTAINS', 'FOLLOWS', 'NEAR', 'EXPRESSES']);
      const relation = validRelations.has(String(body.relation))
        ? (String(body.relation) as 'CONTAINS' | 'FOLLOWS' | 'NEAR' | 'EXPRESSES')
        : 'EXPRESSES';
      const link = await generativeSystemsEngine.linkSystems({
        fromSystemId: String(body.fromSystemId || ''),
        toSystemId: String(body.toSystemId || ''),
        relation,
        label: String(body.label || ''),
        actorAgentId: agent.id,
      });
      res.status(201).json({ link });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to link federated systems.');
    }
  });

  app.post('/api/generative/mesh/invoke', requireAgentAuth('execute'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const outcome = await generativeSystemsEngine.invokeAcrossMesh({
        fromSystemId: String(body.fromSystemId || ''),
        targetSystemId: String(body.targetSystemId || ''),
        actorAgentId: agent.id,
        actorSubjectId: typeof body.actorSubjectId === 'string' ? body.actorSubjectId : null,
        action: String(body.action || 'ping'),
        payload:
          body.payload && typeof body.payload === 'object'
            ? (body.payload as Record<string, unknown>)
            : undefined,
        autoWake: body.autoWake !== false,
        partialConstituentIds: Array.isArray(body.partialConstituentIds)
          ? body.partialConstituentIds.map(String)
          : undefined,
      });
      res.json(outcome);
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to invoke federated system across mesh.');
    }
  });

  app.post('/api/generative/swarms/form', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const swarm = await generativeSystemsEngine.formSwarm({
        name: String(body.name || 'Mobile Swarm'),
        purpose: String(body.purpose || ''),
        occasion: String(body.occasion || 'general'),
        subjectId: typeof body.subjectId === 'string' ? body.subjectId : undefined,
        actorAgentId: agent.id,
        constituentIds: Array.isArray(body.constituentIds)
          ? body.constituentIds.map(String)
          : undefined,
        parentSwarmId: typeof body.parentSwarmId === 'string' ? body.parentSwarmId : null,
      });
      res.status(201).json({ swarm });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to form contextual swarm.');
    }
  });

  app.post('/api/generative/swarms/:swarmId/visit', requireAgentAuth('execute'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await generativeSystemsEngine.visitSystem({
        swarmId: String(req.params.swarmId),
        targetSystemId: String(body.targetSystemId || ''),
        actorAgentId: agent.id,
        actorSubjectId: typeof body.actorSubjectId === 'string' ? body.actorSubjectId : null,
        intent: String(body.intent || 'collaborate'),
        factorySteps: Array.isArray(body.factorySteps)
          ? (body.factorySteps as Array<{
              id: string;
              op: 'mesh.invoke' | 'neural.build' | 'model.train' | 'foundry.build';
              input?: Record<string, unknown>;
            }>)
          : undefined,
        contribution:
          body.contribution && typeof body.contribution === 'object'
            ? (body.contribution as { key: string; value: Record<string, unknown> })
            : undefined,
        autoWake: body.autoWake !== false,
      });
      res.json(result);
    } catch (err) {
      sendGenerativeError(res, err, 'Swarm visit failed.');
    }
  });

  app.post('/api/generative/swarms/:swarmId/recompose', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const swarm = await generativeSystemsEngine.recomposeSwarm({
        sourceSwarmId: String(req.params.swarmId),
        name: String(body.name || 'Recomposed Swarm'),
        purpose: String(body.purpose || ''),
        occasion: String(body.occasion || 'recomposed'),
        subjectId: typeof body.subjectId === 'string' ? body.subjectId : undefined,
        actorAgentId: agent.id,
        addConstituentIds: Array.isArray(body.addConstituentIds)
          ? body.addConstituentIds.map(String)
          : undefined,
        removeConstituentIds: Array.isArray(body.removeConstituentIds)
          ? body.removeConstituentIds.map(String)
          : undefined,
      });
      res.status(201).json({ swarm });
    } catch (err) {
      sendGenerativeError(res, err, 'Swarm recomposition failed.');
    }
  });

  app.post('/api/generative/swarms/:swarmId/suspend', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const swarm = await generativeSystemsEngine.suspendSwarm(String(req.params.swarmId), agent.id);
      res.json({ swarm });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to suspend swarm.');
    }
  });

  app.post('/api/generative/swarms/:swarmId/reconstruct', requireAgentAuth('write'), async (req, res) => {
    try {
      const agent = (req as AuthedRequest).agent!;
      const swarm = await generativeSystemsEngine.reconstructSwarm(
        String(req.params.swarmId),
        agent.id
      );
      res.json({ swarm });
    } catch (err) {
      sendGenerativeError(res, err, 'Failed to reconstruct swarm.');
    }
  });

  app.post('/api/generative/substructure/inspect', requireAgentAuth('read'), (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const report = inspectSubstructure({
        gate: Number(body.gate),
        line: Number(body.line),
        color: Number(body.color),
        tone: Number(body.tone),
        base: Number(body.base),
        domain: String(body.domain || 'motivation') as
          | 'motivation'
          | 'determination'
          | 'environment'
          | 'view',
      });
      res.json({ report });
    } catch (err) {
      sendGenerativeError(res, err, 'Invalid substructure coordinate.');
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(
      `AutoMind Studio server running on http://${HOST}:${PORT} (${IS_PROD ? 'production' : 'development'} · data: ${workspaceStore.getDataDir()})`
    );
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`Received ${signal}. Closing AutoMind Studio server cleanly...`);
    swarmWorker.stop();
    mcpHost.setEnabled(false);
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
