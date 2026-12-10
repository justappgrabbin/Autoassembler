import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createSwarmLearningSession} from './swarmLearning.mjs';
import {createHash,randomUUID} from 'node:crypto';

export async function openSwarmAutonomy({tamedRoot,unifiedRoot,continuityRoot,pass05Root,statePath}) {
  const load=(root,file)=>import(pathToFileURL(resolve(root,file)).href);
  const [{ConsciousnessSwarm},{RecursivePrimitiveKernel}]=await Promise.all([
    load(continuityRoot,'src/consciousness-swarm.mjs'),load(pass05Root,'source/recursive-primitive-kernel.mjs')]);
  let saved;
  try {saved=JSON.parse(await readFile(statePath,'utf8'));} catch(e){if(e.code!=='ENOENT')throw e;}
  if(saved && saved.version!==1)throw Error('Unsupported autonomy checkpoint');
  const history=saved?ConsciousnessSwarm.restore(saved.history):new ConsciousnessSwarm();
  const kernel=saved?RecursivePrimitiveKernel.fromCheckpoint(saved.kernel):new RecursivePrimitiveKernel();
  const jobs=saved?.jobs??[];
  const session=await createSwarmLearningSession(tamedRoot,{unifiedRoot});
  let running=false;
  async function save(){
    await mkdir(dirname(statePath),{recursive:true});
    const temp=statePath+'.'+randomUUID()+'.tmp';
    await writeFile(temp,JSON.stringify({version:1,jobs,history:history.snapshot(),kernel:kernel.exportCheckpoint()}),{flag:'wx',mode:0o600});
    await rename(temp,statePath);
  }
  return {
    async enqueue(id,input,specKey){
      if(running)throw Error('Cannot enqueue during a run');
      if(jobs.some(j=>j.id===id))throw Error('Duplicate job');
      jobs.push({id,input,specKey,status:'pending'});await save();
    },
    async drain(specFactory,{signal}={}){
      if(running)throw Error('Already running');running=true;
      try {
        for(const job of jobs.filter(j=>['pending','running'].includes(j.status))){
          if(signal?.aborted)break;
          job.status='running';await save();
          try {
            const spec=await specFactory(job.specKey,job.input);
            const result=await session.complete(job.input,spec,()=>{},signal);
            if(signal?.aborted){job.status='pending';await save();break;}
            job.status=result.verified?'verified':'blocked';
            job.result=result; 
            if(result.verified){
              const node=history.createPrimitive({kind:'verified-software',value:job.id,properties:{receipt:result.verification?.receipt??result.baseline.receipt}});
              job.node=node.id;
              // Only translate explicitly supported operations from V64's generated standalone formation.
              const code=result.grown?.descendant?.code;
              if(code){
                const steps=JSON.parse(code.match(/^const STEPS = (.*);$/m)[1]);
                const constants=JSON.parse(code.match(/^const CONST = (.*);$/m)[1]);
                const mapped={add:'add',multiply:'mul',subtract:'sub',divide:'div'};
                const refs=Object.fromEntries(spec.requirement.params.map(p=>['$z_'+p,p]));
                for(const p of spec.requirement.params)refs['$a_'+p]=p;
                const name='cap_'+createHash('sha256').update(code).digest('hex').slice(0,20);
                try {
                  const formation={name,inputs:spec.requirement.params,steps:steps.map(s=>{
                    if(!mapped[s.op])throw Error('Unsupported VM operation '+s.op);
                    return {id:s.id,op:mapped[s.op],args:Object.values(s.inputs).map(r=>refs[r]??(Object.hasOwn(constants,r)?{value:constants[r]}:r))};
                  }),output:JSON.parse(code.match(/return v\[(.*)\];/)[1])};
                  // Validate in a temporary checkpoint clone before retaining.
                  const candidate=RecursivePrimitiveKernel.fromCheckpoint(kernel.exportCheckpoint());
                  if(!candidate.get(name))candidate.form(formation);
                  for(const c of spec.requirement.cases)if(JSON.stringify((await candidate.execute(name,c.args)).value)!==JSON.stringify(c.out))throw Error('VM parity failure');
                  if(!kernel.get(name))kernel.form(formation);
                  job.formation=name;
                }catch(e){job.formationBlocked=String(e.message);}
              }
            }
          }catch(e){job.status='blocked';job.error=String(e.message);}
          await save();
        }
      }finally{running=false;}
      return structuredClone(jobs);
    },
    async compose(spec,cases){
      if(running)throw Error('Already running');running=true;
      try{
        const trial=RecursivePrimitiveKernel.fromCheckpoint(kernel.exportCheckpoint());trial.form(spec);
        for(const c of cases)if(JSON.stringify((await trial.execute(spec.name,c.args)).value)!==JSON.stringify(c.out))throw Error('Composition parity failure');
        const f=kernel.form(spec);await save();return f;
      }finally{running=false;}
    },
    execute:(name,args)=>kernel.execute(name,args),
    jobs:()=>structuredClone(jobs)
  };
}
