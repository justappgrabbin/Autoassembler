import {inspectWiring} from './swarmWiring.mjs';
// Optional V64 host adapter. Load the user's intact extracted distribution, not a fork.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createDependencyInspector } from './swarmDependencies.mjs';
import { runHeadlessAssignment } from './headlessSolver.ts';

export async function createSwarmLearningSession(root, {unifiedRoot} = {}) {
  const inspect = unifiedRoot ? await createDependencyInspector(unifiedRoot) : null;
  const load = name => import(pathToFileURL(resolve(root, name)).href);
  const [{LivingSwarm},{OrganismSwarm},{enter},{softwareHost},KL] = await Promise.all(
    ['living.js','organism_swarm.js','morphogenesis.js','hosts.js','klein_local.js'].map(load));
  const S = new LivingSwarm({seed:9}), D = ['Movement','Evolution','Being','Design'];
  for(let i=0;i<64;i++) S.add({gate:i+1,line:1+i%6,color:1+i%6,tone:1+i%6,base:1+i%5,dimension:D[i%4]},'person',.25+i%8*.07,.25+Math.floor(i/8)*.07);
  const O = new OrganismSwarm(S); KL.grow(S); S.link(.11);
  return {
    async complete(input, spec, emit=()=>{}, signal) {
      const wiring=inspectWiring(input.files);
      const dependencies=inspect?.(input.files);
      const baseline=await runHeadlessAssignment(input,emit,signal);
      if(baseline.verified || signal?.aborted) return {wiring,dependencies,baseline,verified:baseline.verified};
      if(!spec) return {wiring,dependencies,baseline,verified:false};
      const path=spec.requirement.path;
      if(input.files.some(f=>f.path===path)) throw Error('V64 adapter only adds missing modules; existing files are preserved');
      const grown=enter(O,softwareHost(spec));
      if(!grown.ok || signal?.aborted || grown.descendant?.path!==path) return {wiring,dependencies,baseline,grown,verified:false};
      const files=[...input.files,{path,content:grown.descendant.code}];
      const verification=await runHeadlessAssignment({...input,files},emit,signal);
      return {wiring,dependencies,baseline,grown,verification,verified:verification.verified,files:verification.verified?files:input.files};
    }
  };
}
