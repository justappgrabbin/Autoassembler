import assert from 'node:assert/strict';
import {openSwarmAutonomy} from './server/swarmAutonomy.mjs';
const [mode,tamedRoot,unifiedRoot,continuityRoot,pass05Root,statePath]=process.argv.slice(2);
const service=await openSwarmAutonomy({tamedRoot,unifiedRoot,continuityRoot,pass05Root,statePath});
const operations=[{id:'add',inputs:{a:'number',b:'number'},output:'number',dimension:'Being',run:({a,b})=>a+b},{id:'multiply',inputs:{a:'number',b:'number'},output:'number',dimension:'Movement',run:({a,b})=>a*b}];
function fixture(){const name='fahrenheit',input='c';
const path=name+'.mjs', cases=[{args:{[input]:100},out:212},{args:{[input]:-40},out:-40},{args:{[input]:0},out:32}];
const files=[{path:'package.json',content:'{"type":"module"}'},{path:'conversion.test.mjs',content:`import test from 'node:test'; import assert from 'node:assert/strict'; import { ${name} } from './${path}'; test('conversion',()=>{assert.equal(${name}(100),212);assert.equal(${name}(-40),-40);assert.equal(${name}(0),32);assert.ok(Math.abs(${name}(37)-98.6)<1e-9);});`}];
const assignment='Complete missing conversion module; preserve tests.';
const spec={name,types:{number:x=>typeof x==='number'},files:[{path:'probe.js',text:`import { ${name} } from './${path}';\n`+cases.map(c=>`assert(${name}(${c.args[input]}) === ${c.out});`).join('\n')}],materials:[{id:input,type:'number',value:100},{id:'ratio',type:'number',value:1.8},{id:'offset',type:'number',value:32}],operations,requirement:{name,path,params:[input],outType:'number',cases}};
return {assignment,files,spec};}

if(mode==='first'){
 const {assignment,files,spec}=fixture();
 await service.enqueue('conversion',{assignment,files,maxIterations:2},'conversion');
 const [job]=await service.drain(()=>spec);
 assert.equal(job.status,'verified');assert(job.formation,job.formationBlocked);assert(job.node);
 assert.equal((await service.execute(job.formation,{c:100})).value,212);
 console.log('First process verified job and saved formation',job.formation);
}else{
 const [job]=service.jobs();assert.equal(job.status,'verified');
 assert.equal((await service.execute(job.formation,{c:0})).value,32);
 const f=await service.compose({name:'doubleConversion',inputs:['c'],parents:[job.formation],steps:[{id:'converted',use:job.formation,args:['c']},{id:'doubled',op:'mul',args:['converted',{value:2}]}],output:'doubled'},[{args:{c:100},out:424},{args:{c:0},out:64}]);
 assert.equal((await service.execute(f.name,{c:-40})).value,-80);
 console.log('Second process restored and composed verified formation',f.name);
}
