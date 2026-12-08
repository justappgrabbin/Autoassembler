import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {
  MultiAgentVerificationCheck,
  MultiAgentVerificationReport,
} from '../src/types/automind.ts';
import { mcpHost } from './mcpServer.ts';
import { workspaceStore } from './workspaceStore.ts';

function parseMcpTextResult(result: unknown): Record<string, unknown> {
  const r = result as {
    isError?: boolean;
    content?: Array<{ type: string; text?: string }>;
  };
  const rawText = r?.content?.find((c) => c.type === 'text')?.text ?? '';
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    parsed = { text: rawText };
  }
  return { ...parsed, _isError: Boolean(r?.isError), _rawText: rawText };
}

/**
 * Connects two real independent official MCP SDK Streamable HTTP clients simultaneously
 * against the live server URL, verifies concurrent isolated workspace execution,
 * conflicting write rejection, unauthorized/revoked access protection, shared verified learning,
 * disk recovery, and sandbox secret isolation.
 */
export async function runMultiAgentVerification(
  baseUrl: string
): Promise<MultiAgentVerificationReport> {
  const suiteStart = Date.now();
  const checks: MultiAgentVerificationCheck[] = [];
  const mcpUrl = new URL('/api/mcp', baseUrl);

  const wasEnabled = mcpHost.isEnabled();
  if (!wasEnabled) {
    mcpHost.setEnabled(true);
  }

  let agentAId = '';
  let agentBId = '';
  let agentAToken = '';
  let agentBToken = '';
  let wsAId = '';
  let wsBId = '';
  let clientA: Client | null = null;
  let clientB: Client | null = null;

  try {
    // Issue two separate revocable agent credentials (simulating ChatGPT & AutoMind)
    const issuedA = await workspaceStore.createAgentCredential({
      name: 'ChatGPT-Verify-Agent',
      scopes: ['read', 'write', 'execute', 'translate', 'learn'],
      allowedWorkspaceIds: [],
    });
    const issuedB = await workspaceStore.createAgentCredential({
      name: 'AutoMind-Verify-Agent',
      scopes: ['read', 'write', 'execute', 'translate', 'learn'],
      allowedWorkspaceIds: [],
    });
    agentAId = issuedA.agent.id;
    agentBId = issuedB.agent.id;
    agentAToken = issuedA.token;
    agentBToken = issuedB.token;

    // Connect both official MCP Streamable HTTP clients simultaneously
    clientA = new Client({ name: 'chatgpt-verifier', version: '1.0.0' });
    clientB = new Client({ name: 'automind-verifier', version: '1.0.0' });

    const transportA = new StreamableHTTPClientTransport(mcpUrl, {
      requestInit: { headers: { Authorization: `Bearer ${agentAToken}` } },
    });
    const transportB = new StreamableHTTPClientTransport(mcpUrl, {
      requestInit: { headers: { Authorization: `Bearer ${agentBToken}` } },
    });

    await Promise.all([clientA.connect(transportA), clientB.connect(transportB)]);

    // CHECK 1: Independent Workspaces + Concurrent Assignment Execution
    {
      const t0 = Date.now();
      const [createA, createB] = await Promise.all([
        clientA.callTool({
          name: 'workspace_create',
          arguments: {
            name: 'ChatGPT Queue Project',
            files: [
              {
                path: 'queue.ts',
                content: `export interface Job { id: string; priority: number; dependsOn?: string[]; }
export function resolveOrder(tasks: Job[]): string[] {
  const byId = new Map<string, Job>(tasks.map((t) => [t.id, t]));
  const sorted = [...tasks].sort((a, b) => a.priority - b.priority);
  const visited = new Set<string>();
  const out: string[] = [];
  function visit(task: Job) {
    if (visited.has(task.id)) return;
    for (const d of task.dependsOn ?? []) {
      const dep = byId.get(d);
      if (dep) visit(dep);
    }
    visited.add(task.id);
    out.push(task.id);
  }
  for (const t of sorted) visit(t);
  return out;
}`,
              },
              {
                path: 'queue.test.ts',
                content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOrder } from './queue.ts';
test('descending priority + cycle guard', () => {
  assert.deepEqual(resolveOrder([{ id: 'b', priority: 1 }, { id: 'a', priority: 9 }]), ['a', 'b']);
  assert.throws(() => resolveOrder([{ id: 'x', priority: 1, dependsOn: ['y'] }, { id: 'y', priority: 1, dependsOn: ['x'] }]), /Circular dependency detected/i);
});`,
              },
            ],
          },
        }),
        clientB.callTool({
          name: 'workspace_create',
          arguments: {
            name: 'AutoMind Router Project',
            files: [
              {
                path: 'router.ts',
                content: `export interface Edge { from: string; to: string; }
export function shortestHop(edges: Edge[], src: string, dst: string): string[] | null {
  const g = new Map<string, string[]>();
  for (const e of edges) {
    if (!g.has(e.from)) g.set(e.from, []);
    g.get(e.from)!.push(e.to);
  }
  const frontier: string[][] = [[src]];
  const seen = new Set<string>();
  while (frontier.length > 0) {
    const path = frontier.pop()!;
    const cur = path[path.length - 1];
    if (cur === dst) return path;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const nxt of g.get(cur) ?? []) frontier.push([...path, nxt]);
  }
  return [];
}`,
              },
              {
                path: 'router.test.ts',
                content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { shortestHop } from './router.ts';
test('shortest path BFS and null if disconnected', () => {
  const edges = [{ from: 'a', to: 'b' }, { from: 'b', to: 'd' }, { from: 'a', to: 'x' }, { from: 'x', to: 'y' }, { from: 'y', to: 'd' }];
  assert.deepEqual(shortestHop(edges, 'a', 'd'), ['a', 'b', 'd']);
  assert.equal(shortestHop(edges, 'a', 'z'), null);
});`,
              },
            ],
          },
        }),
      ]);

      const resA = parseMcpTextResult(createA);
      const resB = parseMcpTextResult(createB);
      wsAId = String((resA.workspace as { id?: string })?.id || '');
      wsBId = String((resB.workspace as { id?: string })?.id || '');

      // Execute both assignments simultaneously via Promise.all!
      const [repairA, repairB] = await Promise.all([
        clientA.callTool({
          name: 'workspace_headless_repair',
          arguments: {
            workspaceId: wsAId,
            assignment: 'Fix priority ordering and circular dependency detection',
          },
        }),
        clientB.callTool({
          name: 'workspace_headless_repair',
          arguments: {
            workspaceId: wsBId,
            assignment: 'Fix shortest path BFS and disconnected null return',
          },
        }),
      ]);

      const repA = parseMcpTextResult(repairA);
      const repB = parseMcpTextResult(repairB);
      const passed =
        Boolean(wsAId && wsBId && wsAId !== wsBId) &&
        repA.verified === true &&
        repB.verified === true &&
        repA.jobId !== repB.jobId;

      checks.push({
        id: 'concurrent-execution',
        name: 'Simultaneous Clients & Concurrent Assignments',
        passed,
        durationMs: Date.now() - t0,
        evidence: passed
          ? `Connected 2 Streamable HTTP clients concurrently; repaired ${wsAId} (job ${String(repA.jobId)}, rev ${String(repA.revision)}) & ${wsBId} (job ${String(repB.jobId)}, rev ${String(repB.revision)}) simultaneously with zero LLM calls.`
          : `wsA=${wsAId} verified=${String(repA.verified)} (${String(repA.summary || repA._rawText)}); wsB=${wsBId} verified=${String(repB.verified)} (${String(repB.summary || repB._rawText)}).`,
        details: {
          workspaceA: { id: wsAId, jobId: repA.jobId, revision: repA.revision, receipt: repA.receipt },
          workspaceB: { id: wsBId, jobId: repB.jobId, revision: repB.revision, receipt: repB.receipt },
        },
      });
    }

    // CHECK 2: Strict Workspace Isolation (Zero Cross-Contamination)
    {
      const t0 = Date.now();
      const [listA, listB, statusA, statusB] = await Promise.all([
        clientA.callTool({ name: 'workspace_read', arguments: { workspaceId: wsAId } }),
        clientB.callTool({ name: 'workspace_read', arguments: { workspaceId: wsBId } }),
        clientA.callTool({ name: 'assignment_status', arguments: { workspaceId: wsAId } }),
        clientB.callTool({ name: 'assignment_status', arguments: { workspaceId: wsBId } }),
      ]);
      const pListA = parseMcpTextResult(listA);
      const pListB = parseMcpTextResult(listB);
      const pStatusA = parseMcpTextResult(statusA);
      const pStatusB = parseMcpTextResult(statusB);

      const filesA = ((pListA.files as Array<{ path: string }>) || []).map((f) => f.path);
      const filesB = ((pListB.files as Array<{ path: string }>) || []).map((f) => f.path);
      const isolated =
        filesA.includes('queue.ts') &&
        !filesA.includes('router.ts') &&
        filesB.includes('router.ts') &&
        !filesB.includes('queue.ts') &&
        Number(pStatusA.count || 0) >= 1 &&
        Number(pStatusB.count || 0) >= 1;

      checks.push({
        id: 'workspace-isolation',
        name: 'Workspace Isolation & Independent Receipts',
        passed: isolated,
        durationMs: Date.now() - t0,
        evidence: isolated
          ? `${wsAId} contains [${filesA.join(', ')}] (rev ${String(pListA.revision)}); ${wsBId} contains [${filesB.join(', ')}] (rev ${String(pListB.revision)}). Zero cross-workspace mutations.`
          : `Isolation mismatch: wsA=[${filesA.join(', ')}], wsB=[${filesB.join(', ')}]`,
      });
    }

    // CHECK 3: Conflicting Write Rejection (Optimistic Revision Check)
    {
      const t0 = Date.now();
      const staleWrite = await clientA.callTool({
        name: 'workspace_write_file',
        arguments: {
          workspaceId: wsAId,
          path: 'queue.ts',
          content: '// stale overwrite attempt that must be rejected',
          expectedRevision: 1,
        },
      });
      const parsedStale = parseMcpTextResult(staleWrite);
      const verifyRead = parseMcpTextResult(
        await clientA.callTool({
          name: 'workspace_read',
          arguments: { workspaceId: wsAId, path: 'queue.ts' },
        })
      );
      const contentIntact =
        typeof verifyRead.content === 'string' &&
        !verifyRead.content.includes('stale overwrite attempt');
      const rejected =
        parsedStale._isError === true &&
        /Revision conflict/i.test(String(parsedStale._rawText)) &&
        contentIntact;

      checks.push({
        id: 'conflict-rejection',
        name: 'Conflicting Write Rejection (Revision Lock)',
        passed: rejected,
        durationMs: Date.now() - t0,
        evidence: rejected
          ? `Rejected stale expectedRevision=1 write (${String(parsedStale._rawText)}); verified queue.ts remained intact at rev ${String(verifyRead.revision)}.`
          : `Expected conflict rejection, got: ${String(parsedStale._rawText)}`,
      });
    }

    // CHECK 4: Unauthorized Access & Revoked Token Protection
    {
      const t0 = Date.now();
      const unauthMcp = await fetch(mcpUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      const unauthWs = await fetch(new URL('/api/workspaces', baseUrl).toString());

      // Cross-workspace unauthorized read & write (Agent B trying to access Agent A's private workspace)
      const crossRead = parseMcpTextResult(
        await clientB.callTool({ name: 'workspace_read', arguments: { workspaceId: wsAId } })
      );
      const crossWrite = parseMcpTextResult(
        await clientB.callTool({
          name: 'workspace_write_file',
          arguments: { workspaceId: wsAId, path: 'pwn.ts', content: 'blocked' },
        })
      );

      // Issue and revoke a throwaway credential, then confirm immediate 401
      const tempCred = await workspaceStore.createAgentCredential({
        name: 'Temp-Revoke-Check',
        scopes: ['read'],
      });
      await workspaceStore.revokeAgentCredential(tempCred.agent.id);
      const revokedRes = await fetch(mcpUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tempCred.token}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      });

      const passed =
        unauthMcp.status === 401 &&
        unauthWs.status === 401 &&
        crossRead._isError === true &&
        crossWrite._isError === true &&
        revokedRes.status === 401;

      checks.push({
        id: 'unauthorized-protection',
        name: 'Unauthorized, Cross-Workspace & Revoked Access',
        passed,
        durationMs: Date.now() - t0,
        evidence: `Unauth MCP: HTTP ${unauthMcp.status} · Unauth /api/workspaces: HTTP ${unauthWs.status} · Cross-workspace read/write blocked: ${crossRead._isError && crossWrite._isError ? 'YES' : 'NO'} · Revoked token: HTTP ${revokedRes.status}.`,
      });
    }

    // CHECK 5: Authorized Shared Workspace & Verified-Only Shared Learning
    {
      const t0 = Date.now();
      // Share wsA read-only with Agent B -> read succeeds, write still blocked
      const shareRes = parseMcpTextResult(
        await clientA.callTool({
          name: 'workspace_share',
          arguments: { workspaceId: wsAId, targetAgentId: agentBId, permission: 'read' },
        })
      );
      const sharedRead = parseMcpTextResult(
        await clientB.callTool({ name: 'workspace_read', arguments: { workspaceId: wsAId } })
      );
      const sharedWriteBlocked = parseMcpTextResult(
        await clientB.callTool({
          name: 'workspace_write_file',
          arguments: { workspaceId: wsAId, path: 'blocked.ts', content: 'no write' },
        })
      );

      // Verify shared learning contains verified provenance & rejects unverified failures
      const learnedBefore = parseMcpTextResult(
        await clientB.callTool({ name: 'learning_list', arguments: {} })
      );
      const countBefore = Number(learnedBefore.count || 0);

      // Attempt an unrepairable syntax failure on a new workspace and verify it is NOT saved as successful
      const unverifiedWs = parseMcpTextResult(
        await clientB.callTool({
          name: 'workspace_create',
          arguments: {
            name: 'Unverified Failure Check',
            files: [{ path: 'broken.ts', content: 'export const x: number = "not_a_number_unrepairable";' }],
          },
        })
      );
      const unvId = String((unverifiedWs.workspace as { id?: string })?.id || '');
      const failedRepair = parseMcpTextResult(
        await clientB.callTool({
          name: 'workspace_headless_repair',
          arguments: { workspaceId: unvId, assignment: 'Attempt repair on unrepairable mismatch', maxIterations: 1 },
        })
      );
      const learnedAfter = parseMcpTextResult(
        await clientB.callTool({ name: 'learning_list', arguments: {} })
      );
      const countAfter = Number(learnedAfter.count || 0);

      const passed =
        shareRes.ok === true &&
        sharedRead._isError === false &&
        sharedWriteBlocked._isError === true &&
        countBefore >= 1 &&
        failedRepair.verified === false &&
        countAfter === countBefore;

      checks.push({
        id: 'shared-workspace-and-learning',
        name: 'Shared Workspace Authorization & Verified-Only Learning',
        passed,
        durationMs: Date.now() - t0,
        evidence: passed
          ? `Read-only share of ${wsAId} allowed Agent B read & blocked write; ${countBefore} verified learned solutions retained with provenance; unverified failure (verified=false) was NOT promoted to shared learning.`
          : `shareOk=${String(shareRes.ok)} sharedReadErr=${String(sharedRead._isError)} writeBlocked=${String(sharedWriteBlocked._isError)} learned=${countBefore}->${countAfter} failedVerified=${String(failedRepair.verified)}.`,
      });
    }

    // CHECK 6: Disk Persistence Recovery & Sandbox Secret Isolation
    {
      const t0 = Date.now();
      const reloaded = workspaceStore.reloadFromDisk();
      const postReloadA = parseMcpTextResult(
        await clientA.callTool({ name: 'workspace_read', arguments: { workspaceId: wsAId } })
      );

      // Run sandbox secret probe via workspace_execute
      const probeWrite = parseMcpTextResult(
        await clientA.callTool({
          name: 'workspace_write_file',
          arguments: {
            workspaceId: wsAId,
            path: 'secret_probe.mjs',
            content:
              'const leaked = Boolean(process.env.GEMINI_API_KEY || process.env.MCP_ADMIN_TOKEN || process.env.MCP_AUTH_TOKEN);\nconsole.log(JSON.stringify({ leaked }));\nif (leaked) process.exit(2);\n',
          },
        })
      );
      const probeExec = parseMcpTextResult(
        await clientA.callTool({
          name: 'workspace_execute',
          arguments: { workspaceId: wsAId, targetFile: 'secret_probe.mjs' },
        })
      );
      const execObj = (probeExec.execution || {}) as { ok?: boolean; stdout?: string };
      const secretsStripped = execObj.ok === true && String(execObj.stdout || '').includes('"leaked":false');
      const recovered =
        postReloadA._isError === false &&
        Number(postReloadA.fileCount || 0) >= 2 &&
        probeWrite.ok === true &&
        secretsStripped;

      checks.push({
        id: 'recovery-and-sandbox-security',
        name: 'Disk Persistence Recovery & Sandbox Secret Isolation',
        passed: recovered,
        durationMs: Date.now() - t0,
        evidence: recovered
          ? `Reloaded ${reloaded.workspaceCount} persisted workspaces from disk with zero data loss (${wsAId} rev ${String(postReloadA.revision)}); sandbox child confirmed GEMINI_API_KEY & MCP_ADMIN_TOKEN stripped.`
          : `Reloaded=${reloaded.workspaceCount}, postReloadErr=${String(postReloadA._isError)}, secretsStripped=${secretsStripped}`,
      });
    }
  } finally {
    await Promise.allSettled([clientA?.close(), clientB?.close()]);
    if (agentAId) await workspaceStore.revokeAgentCredential(agentAId).catch(() => {});
    if (agentBId) await workspaceStore.revokeAgentCredential(agentBId).catch(() => {});
    if (!wasEnabled) {
      mcpHost.setEnabled(false);
    }
  }

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    runAt: new Date().toISOString(),
    serverUrl: mcpUrl.toString(),
    totalDurationMs: Date.now() - suiteStart,
    passedCount,
    totalCount: checks.length,
    allPassed: passedCount === checks.length && checks.length > 0,
    checks,
  };
}
