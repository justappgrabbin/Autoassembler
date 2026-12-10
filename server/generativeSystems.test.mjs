import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  DIMENSIONAL_MAPPING_RECONCILIATION,
  ESTABLISHED_FACTORIES,
  advanceStructuralDynamics,
  colorHarmonicPartner,
  evaluateSubstructureRelation,
  formatContactAddress,
  getAuthorityProvenance,
  inspectSubstructure,
} from './generativeAuthorities/index.ts';
import { GenerativeSystemsEngine } from './generativeSystemsEngine.ts';
import { morphologicalEngine } from './morphologicalEngine.ts';
import { ForbiddenError } from './workspaceStore.ts';

const execFileAsync = promisify(execFile);

async function makeTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

test('1. Upstream authority provenance, COLORS p. 40 Base 1-5 reconciliation, structural dynamics, and domain-scoped substructure', () => {
  const provenance = getAuthorityProvenance();
  assert.equal(provenance.fileCount, 27);
  assert.equal(provenance.sourceCommit, 'ce1704d5d53d5729b499463f7eeaf5dcd5091550');

  // Primary text Ra Uru Hu COLORS p. 40 & upstream state-space/constants.js
  assert.deepEqual(DIMENSIONAL_MAPPING_RECONCILIATION.authoritativeInterrogative, {
    Who: 'Space',
    Where: 'Movement',
    What: 'Evolution',
    When: 'Being',
    Why: 'Design',
  });
  // Verbatim upstream phase_space_engine.js donor preserved transparently
  assert.deepEqual(DIMENSIONAL_MAPPING_RECONCILIATION.donorPhaseSpaceInterrogative, {
    Who: 'Space',
    What: 'Movement',
    Where: 'Being',
    When: 'Evolution',
    Why: 'Design',
  });

  // Structural dynamics must compute P strictly as emergent and reject P as primitive input
  const dyn = advanceStructuralDynamics({
    vectors: { M: [1, 2], E: [2, 1], B: [1, 1], I: [3, 1] },
    tensor: [
      [1, 0.2, 0.1, 0.3],
      [0.2, 1, 0.2, 0.1],
      [0.1, 0.2, 1, 0.2],
      [0.3, 0.1, 0.2, 1],
    ],
    readout: { MI: 0.5, EB: 0.5 },
  });
  assert.equal(dyn.P.role, 'emergent');
  assert.ok(Array.isArray(dyn.P.value) && dyn.P.value.length === 2);

  assert.throws(() => {
    advanceStructuralDynamics({
      vectors: { M: [1], E: [1], B: [1], I: [1], P: [1] },
      tensor: [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ],
    });
  }, /P is emergent|P must remain emergent/i);

  // Domain-scoped Color M(c, d), Tone separation, harmonic involution T(T(c)) === c
  for (let c = 1; c <= 6; c++) {
    const partner = colorHarmonicPartner(c);
    assert.equal(colorHarmonicPartner(partner), c);
    assert.equal(evaluateSubstructureRelation(c, c), 'resonance');
    assert.equal(evaluateSubstructureRelation(c, partner), 'harmony');
  }
  assert.equal(evaluateSubstructureRelation(1, 3), 'dissonance');

  const mot = inspectSubstructure({ gate: 1, line: 1, color: 4, tone: 1, base: 5, domain: 'motivation' });
  const det = inspectSubstructure({ gate: 1, line: 1, color: 4, tone: 1, base: 5, domain: 'determination' });
  const env = inspectSubstructure({ gate: 1, line: 1, color: 4, tone: 1, base: 5, domain: 'environment' });
  const view = inspectSubstructure({ gate: 1, line: 1, color: 4, tone: 1, base: 5, domain: 'view' });

  assert.equal(mot.colorEntry.keynote, 'Need');
  assert.equal(det.colorEntry.keynote, 'Touch');
  assert.equal(env.colorEntry.keynote, 'Mountains');
  assert.equal(view.colorEntry.keynote, 'Wanting');
  assert.equal(mot.colorEntry.harmonicPartner, 1);
  assert.equal(mot.relations.lineToColor, 'harmony');
  assert.equal(mot.toneEntry.theme, 'Security');
  assert.equal(mot.toneEntry.directLinkToLine, false);
  assert.equal(mot.baseEntry.dimension, 'Space');
  assert.equal(mot.baseEntry.interrogative, 'Who?');
  assert.equal(mot.geometry.totalSubdivisions, 69120);
});

test('2. Lossless MorphMir persistence, genuine RAM offloading, versioned & partial wake, and TRUE cross-process restart restoration', async () => {
  const dataDir = await makeTempDir('automind-gen-restart-');
  try {
    const engine = new GenerativeSystemsEngine(dataDir);
    const sys = await engine.assembleGenerativeSystem({
      name: 'Continuity Lab Alpha',
      purpose: 'Ingest, analyze, organize, and preserve engineering workspaces',
      occasion: 'research-continuity',
      actorAgentId: 'agent-alice',
      initialAppState: { stage: 'v1-init', openTabs: ['overview'] },
      initialPrivateState: { secretKey: 'alice-private-vault-key' },
      unfinishedOperations: [
        {
          title: 'Finish dependency graph alignment',
          stepIndex: 2,
          totalSteps: 5,
          continuationCursor: 'cursor:graph:step-2',
          pendingPayload: { remainingNodes: 7 },
        },
      ],
      verifyInSandbox: true,
    });

    assert.equal(sys.operationKind, 'generative-formation');
    assert.equal(sys.inMemoryLoaded, true);
    assert.equal(sys.sandboxVerification?.ok, true);
    assert.ok(sys.contactCode.split('.').length === 7, 'Contact address must stop at Base (7 fields)');
    assert.equal(formatContactAddress(sys.canonicalAddress), sys.contactCode);

    const cpV1 = await engine.captureCheckpoint(sys.id, 'agent-alice', 'milestone-v1');

    // Mutate state & advance phase space before suspending
    const mutated = await engine.mutateSystemState({
      systemId: sys.id,
      actorAgentId: 'agent-alice',
      applicationStatePatch: { stage: 'v2-work', openTabs: ['overview', 'phase-inspector'] },
      runtimeDependenciesPatch: { customRuntimePlugin: '2.4.1' },
      addUnfinishedOperation: {
        title: 'Run final verification pass',
        stepIndex: 1,
        totalSteps: 2,
        continuationCursor: 'cursor:verify:step-1',
        pendingPayload: { suite: 'full' },
      },
      advancePhase: true,
      note: 'Advanced to v2-work',
    });
    const expectedTick = mutated.phaseSpace.tick;
    const expectedSeed = mutated.phaseSpace.seed;
    const expectedVector = [...mutated.phaseSpace.currentVector];
    assert.ok(expectedTick > sys.phaseSpace.tick);

    // Suspend & genuinely offload from RAM
    const offloaded = await engine.suspendAndOffload(sys.id, 'agent-alice', 'Idle suspension test');
    assert.equal(offloaded.system.lifecycle, 'suspended-offloaded');
    assert.equal(offloaded.system.inMemoryLoaded, false);
    assert.ok(offloaded.freedMemoryBytes > 0);

    const snapAfterOffload = await engine.getSnapshot('agent-alice');
    assert.equal(snapAfterOffload.stats.activeInMemoryBytes, 0);
    assert.equal(snapAfterOffload.stats.dormantOffloadedSystems, 1);

    // TRUE CROSS-PROCESS RESTART: spawn a completely separate Node/tsx process against the same dataDir!
    const childScript = `
      import { GenerativeSystemsEngine } from './server/generativeSystemsEngine.ts';
      const eng = new GenerativeSystemsEngine(${JSON.stringify(dataDir)});
      const snapBefore = await eng.getSnapshot('agent-alice');
      const restored = await eng.reconstructSystem({
        systemId: ${JSON.stringify(sys.id)},
        actorAgentId: 'agent-alice',
      });
      const v1Restored = await eng.reconstructSystem({
        systemId: ${JSON.stringify(sys.id)},
        actorAgentId: 'agent-alice',
        versionId: ${JSON.stringify(cpV1.versionId)},
      });
      await eng.suspendAndOffload(${JSON.stringify(sys.id)}, 'agent-alice', 'Prep partial wake');
      const partial = await eng.reconstructSystem({
        systemId: ${JSON.stringify(sys.id)},
        actorAgentId: 'agent-alice',
        partialConstituentIds: ${JSON.stringify(sys.constituentIds.slice(0, 1))},
      });
      console.log(JSON.stringify({
        dormantBeforeWake: snapBefore.systems[0].lifecycle,
        dormantInMemory: snapBefore.systems[0].inMemoryLoaded,
        exactOpKind: restored.operationKind,
        exactSha: restored.verifiedSha256,
        exactAppState: restored.system.activeRuntime.applicationState,
        exactPrivateState: restored.system.activeRuntime.privateState,
        exactDeps: restored.system.activeRuntime.runtimeDependencies,
        exactUnfinished: restored.system.activeRuntime.unfinishedOperations,
        exactPhaseTick: restored.system.phaseSpace.tick,
        exactPhaseSeed: restored.system.phaseSpace.seed,
        exactPhaseVector: restored.system.phaseSpace.currentVector,
        v1OpKind: v1Restored.operationKind,
        v1Stage: v1Restored.system.activeRuntime.applicationState.stage,
        partialOpKind: partial.operationKind,
        partialLifecycle: partial.system.lifecycle,
        partialLoadedCount: partial.system.activeRuntime.loadedConstituentIds.length,
      }));
    `;

    const { stdout } = await execFileAsync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', childScript],
      { cwd: process.cwd(), timeout: 20000 }
    );
    const parsed = JSON.parse(stdout.trim().split('\n').pop());

    assert.equal(parsed.dormantBeforeWake, 'suspended-offloaded');
    assert.equal(parsed.dormantInMemory, false);
    assert.equal(parsed.exactOpKind, 'exact-restoration');
    assert.equal(parsed.exactSha, offloaded.checkpoint.stateSha256);
    assert.equal(parsed.exactAppState.stage, 'v2-work');
    assert.deepEqual(parsed.exactAppState.openTabs, ['overview', 'phase-inspector']);
    assert.equal(parsed.exactPrivateState.secretKey, 'alice-private-vault-key');
    assert.equal(parsed.exactDeps.customRuntimePlugin, '2.4.1');
    assert.equal(parsed.exactUnfinished.length, 2);
    assert.equal(parsed.exactUnfinished[0].continuationCursor, 'cursor:graph:step-2');
    assert.equal(parsed.exactPhaseTick, expectedTick);
    assert.equal(parsed.exactPhaseSeed, expectedSeed);
    assert.deepEqual(parsed.exactPhaseVector, expectedVector);

    // Versioned rollback and partial instantiation verified across process restart
    assert.equal(parsed.v1OpKind, 'versioned-reconstruction');
    assert.equal(parsed.v1Stage, 'v1-init');
    assert.equal(parsed.partialOpKind, 'partial-instantiation');
    assert.equal(parsed.partialLifecycle, 'partially-instantiated');
    assert.equal(parsed.partialLoadedCount, 1);

    // Dissolution preserves landed history and checkpoints while freeing RAM
    const engine2 = new GenerativeSystemsEngine(dataDir);
    const dissolved = await engine2.dissolveSystem(sys.id, 'agent-alice', 'End of session');
    assert.equal(dissolved.lifecycle, 'dissolved');
    assert.equal(dissolved.inMemoryLoaded, false);
    assert.ok(dissolved.history.length >= 4);
    assert.ok(dissolved.checkpoints.length >= 2);
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('3. Federated mesh discovery, Base privacy boundary, permission rejection, private-state isolation, and wake-on-demand', async () => {
  const dataDir = await makeTempDir('automind-gen-mesh-');
  try {
    const engine = new GenerativeSystemsEngine(dataDir);

    const aliceFederated = await engine.assembleGenerativeSystem({
      name: 'Alice Federated System',
      purpose: 'Shared engineering registry with private internal vault',
      occasion: 'federated-service',
      actorAgentId: 'agent-alice',
      visibility: 'federated',
      initialPrivateState: { vaultSecret: 'TOP-SECRET-ALICE-ONLY' },
      verifyInSandbox: false,
    });

    const alicePrivate = await engine.assembleGenerativeSystem({
      name: 'Alice Private Sandbox',
      purpose: 'Private personal notes',
      occasion: 'private-journal',
      actorAgentId: 'agent-alice',
      visibility: 'private',
      verifyInSandbox: false,
    });

    const bobSystem = await engine.assembleGenerativeSystem({
      name: 'Bob Collaborator System',
      purpose: 'External partner system',
      occasion: 'partner-ops',
      actorAgentId: 'agent-bob',
      visibility: 'federated',
      verifyInSandbox: false,
    });

    // Unauthorized agent Eve:
    const eveSnap = await engine.getSnapshot('agent-eve');
    assert.equal(
      eveSnap.systems.some((s) => s.id === alicePrivate.id),
      false,
      'Private system must not appear in unauthorized discovery'
    );
    const eveViewOfAlice = eveSnap.systems.find((s) => s.id === aliceFederated.id);
    assert.ok(eveViewOfAlice, 'Federated system is discoverable at Base boundary');
    assert.equal(eveViewOfAlice.contactCode, aliceFederated.contactCode);
    assert.equal(
      eveViewOfAlice.canonicalCode,
      `${aliceFederated.contactCode}.[REDACTED-BELOW-BASE]`
    );
    assert.equal(eveViewOfAlice.activeRuntime, undefined);

    await assert.rejects(
      () => engine.getSystem(alicePrivate.id, 'agent-eve'),
      ForbiddenError
    );
    await assert.rejects(
      () =>
        engine.invokeAcrossMesh({
          fromSystemId: bobSystem.id,
          targetSystemId: aliceFederated.id,
          actorAgentId: 'agent-eve',
          action: 'steal-state',
        }),
      ForbiddenError
    );

    // Authorize Bob on Alice's federated system, offload Alice's system, then Bob wakes it on demand
    await engine.updatePermissions({
      systemId: aliceFederated.id,
      actorAgentId: 'agent-alice',
      authorizedAgentIds: ['agent-bob'],
    });
    await engine.suspendAndOffload(aliceFederated.id, 'agent-alice', 'Sleep until mesh call');

    const link = await engine.linkSystems({
      fromSystemId: bobSystem.id,
      toSystemId: aliceFederated.id,
      relation: 'EXPRESSES',
      label: 'partner-api',
      actorAgentId: 'agent-bob',
    });
    assert.equal(link.relation, 'EXPRESSES');

    const invokeOutcome = await engine.invokeAcrossMesh({
      fromSystemId: bobSystem.id,
      targetSystemId: aliceFederated.id,
      actorAgentId: 'agent-bob',
      action: 'query-manifest',
      autoWake: true,
    });
    assert.equal(invokeOutcome.ok, true);
    assert.equal(invokeOutcome.wokeDormantSystem, true);
    assert.equal(invokeOutcome.response.privateStateShared, false);
    assert.equal(
      JSON.stringify(invokeOutcome).includes('TOP-SECRET-ALICE-ONLY'),
      false,
      'Private state must NEVER cross federated mesh'
    );
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('4. Mobile & composable swarms over the 4 established factories with cross-system visits, lineage, recomposition, and private-state isolation', async () => {
  const dataDir = await makeTempDir('automind-gen-swarm-');
  try {
    const engine = new GenerativeSystemsEngine(dataDir);

    const sysA = await engine.assembleGenerativeSystem({
      name: 'Observatory Node A',
      purpose: 'Signal ingestion and morphological extraction',
      occasion: 'observation',
      actorAgentId: 'agent-alice',
      initialPrivateState: { privateToken: 'DO-NOT-LEAK-FROM-A' },
      verifyInSandbox: false,
    });

    const sysB = await engine.assembleGenerativeSystem({
      name: 'Synthesis Node B',
      purpose: 'Dormant downstream builder ready for swarm contributions',
      occasion: 'synthesis',
      actorAgentId: 'agent-alice',
      initialPrivateState: { privateToken: 'DO-NOT-LEAK-FROM-B' },
      verifyInSandbox: false,
    });

    await engine.suspendAndOffload(sysB.id, 'agent-alice', 'Dormant until swarm arrival');

    const swarm1 = await engine.formSwarm({
      name: 'Explorer Swarm One',
      purpose: 'Visit Observatory A then wake Synthesis B and contribute findings',
      occasion: 'field-expedition',
      actorAgentId: 'agent-alice',
    });

    // Must preserve exactly the 4 established factories — never introduce a 5th factory
    assert.deepEqual(swarm1.establishedFactories, [...ESTABLISHED_FACTORIES]);
    assert.equal(swarm1.establishedFactories.length, 4);

    // Unauthorized agent cannot hijack Alice's swarm
    await assert.rejects(
      () =>
        engine.visitSystem({
          swarmId: swarm1.id,
          targetSystemId: sysA.id,
          actorAgentId: 'agent-eve',
          intent: 'hijack',
        }),
      ForbiddenError
    );

    // Visit System A
    const visitA = await engine.visitSystem({
      swarmId: swarm1.id,
      targetSystemId: sysA.id,
      actorAgentId: 'agent-alice',
      intent: 'gather-non-private-structure',
      factorySteps: [
        { id: 'step_tool', op: 'mesh.invoke', input: { toolId: 'tool-factory', input: { text: 'inspect A' } } },
        { id: 'step_nn', op: 'neural.build', input: { architecture: 'mlp-4x4', text: 'encode A' } },
      ],
    });
    assert.equal(visitA.visit.authorized, true);
    assert.ok(visitA.visit.factoryOpsExecuted.includes('mesh.invoke'));
    assert.ok(visitA.visit.factoryOpsExecuted.includes('neural.build'));

    // Visit dormant System B (waking it and executing model.train + foundry.build + delivering contribution)
    const visitB = await engine.visitSystem({
      swarmId: swarm1.id,
      targetSystemId: sysB.id,
      actorAgentId: 'agent-alice',
      intent: 'wake-and-contribute',
      autoWake: true,
      factorySteps: [
        { id: 'step_model', op: 'model.train', input: { epochs: 3, text: 'adapt for B' } },
        { id: 'step_foundry', op: 'foundry.build', input: { artifact: 'bridge-module', text: 'build B' } },
      ],
      contribution: {
        key: 'expeditionFindings',
        value: { source: sysA.name, verified: true },
      },
    });
    assert.equal(visitB.visit.wokeDormantSystem, true);
    assert.equal(visitB.visit.contributedArtifactKey, 'expeditionFindings');
    assert.equal(visitB.targetSystem.lifecycle, 'active');

    // Private state from A and B must NEVER leak into swarm constituents
    const serializedSwarm = JSON.stringify(visitB.swarm);
    assert.equal(serializedSwarm.includes('DO-NOT-LEAK-FROM-A'), false);
    assert.equal(serializedSwarm.includes('DO-NOT-LEAK-FROM-B'), false);

    // Suspend & reconstruct swarm from MorphMir, then recompose into Swarm 2 for a new occasion
    const suspendedSwarm = await engine.suspendSwarm(swarm1.id, 'agent-alice');
    assert.equal(suspendedSwarm.lifecycle, 'suspended-offloaded');
    assert.equal(suspendedSwarm.inMemoryLoaded, false);

    const reconstructedSwarm = await engine.reconstructSwarm(swarm1.id, 'agent-alice');
    assert.equal(reconstructedSwarm.lifecycle, 'active');
    assert.equal(reconstructedSwarm.visitHistory.length, 2);

    const swarm2 = await engine.recomposeSwarm({
      sourceSwarmId: swarm1.id,
      name: 'Recomposed Studio Swarm Two',
      purpose: 'Carry expedition knowledge into creative prototyping',
      occasion: 'creative-prototyping',
      actorAgentId: 'agent-alice',
    });

    assert.equal(swarm2.parentSwarmId, swarm1.id);
    assert.ok(swarm2.constituents.length > 0);
    for (const c of swarm2.constituents) {
      assert.ok(c.lineageFormationIds.includes(swarm1.id));
      assert.ok(c.lineageFormationIds.includes(swarm2.id));
      assert.ok(
        c.acquiredProperties.length > 0,
        'Acquired non-private properties must carry forward across swarm recomposition'
      );
    }
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('5. Contextual generative assembly produces measurably distinct verified systems for different subjects & occasions while preserving earlier formations', async () => {
  const dataDir = await makeTempDir('automind-gen-context-');
  try {
    const engine = new GenerativeSystemsEngine(dataDir);

    const subA = await morphologicalEngine.registerSubject({
      displayName: 'Subject Aria (Research)',
      birthDate: '1990-04-12',
      birthTime: '08:15',
      birthLocation: 'Seattle',
      explicitProfile: '1/3',
      explicitGates: [
        { planet: 'Sun', polarity: 'personality', gate: 1, line: 1 },
        { planet: 'Earth', polarity: 'personality', gate: 8, line: 1 },
        { planet: 'Sun', polarity: 'design', gate: 43, line: 3 },
        { planet: 'Earth', polarity: 'design', gate: 23, line: 3 },
      ],
    });

    const subB = await morphologicalEngine.registerSubject({
      displayName: 'Subject Orion (Creative)',
      birthDate: '1986-11-22',
      birthTime: '21:40',
      birthLocation: 'Austin',
      explicitProfile: '5/1',
      explicitGates: [
        { planet: 'Sun', polarity: 'personality', gate: 34, line: 5 },
        { planet: 'Earth', polarity: 'personality', gate: 20, line: 5 },
        { planet: 'Sun', polarity: 'design', gate: 12, line: 1 },
        { planet: 'Earth', polarity: 'design', gate: 22, line: 1 },
      ],
    });

    const sysResearch = await engine.assembleGenerativeSystem({
      name: 'Aria Research System',
      purpose: 'Ingest scientific papers, verify proofs, and organize structured knowledge',
      occasion: 'research',
      subjectId: subA.id,
      actorAgentId: 'agent-alice',
      verifyInSandbox: true,
    });

    const sysCreative = await engine.assembleGenerativeSystem({
      name: 'Orion Creative System',
      purpose: 'Compose interactive audio-visual worlds and spatial scenes',
      occasion: 'creative-worldbuilding',
      subjectId: subB.id,
      actorAgentId: 'agent-alice',
      verifyInSandbox: true,
    });

    assert.equal(sysResearch.sandboxVerification?.ok, true);
    assert.equal(sysCreative.sandboxVerification?.ok, true);
    assert.notEqual(sysResearch.canonicalCode, sysCreative.canonicalCode);
    assert.notDeepEqual(sysResearch.phaseSpace.currentVector, sysCreative.phaseSpace.currentVector);
    assert.notEqual(sysResearch.subjectId, sysCreative.subjectId);

    // Earlier system remains independently intact and addressable
    const earlierCheck = await engine.getSystem(sysResearch.id, 'agent-alice');
    assert.equal(earlierCheck.name, 'Aria Research System');
    assert.equal(earlierCheck.occasion, 'research');
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
