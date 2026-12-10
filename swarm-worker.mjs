// One-shot persistent worker, suitable for a local scheduler. Trusted config module supplies task specifications.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {openSwarmAutonomy} from './server/swarmAutonomy.mjs';
const {default:config,specFactory}=await import(pathToFileURL(resolve(process.argv[2])).href);
const service=await openSwarmAutonomy(config);
const controller=new AbortController();
process.once('SIGINT',()=>controller.abort());
process.once('SIGTERM',()=>controller.abort());
for(const job of config.jobs??[])if(!service.jobs().some(j=>j.id===job.id))await service.enqueue(job.id,job.input,job.specKey);
const jobs=await service.drain(specFactory,{signal:controller.signal});
console.log(JSON.stringify(jobs.map(({id,status,formation,error,formationBlocked})=>({id,status,formation,error,formationBlocked})),null,2));
if(jobs.some(j=>j.status==='blocked'))process.exitCode=1;
