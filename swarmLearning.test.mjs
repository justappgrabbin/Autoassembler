import {createSwarmLearningSession} from './server/swarmLearning.mjs';
import assert from 'node:assert/strict';
const session=await createSwarmLearningSession(process.argv[2], {unifiedRoot:process.argv[3]});
const operations=[{id:'add',inputs:{a:'number',b:'number'},output:'number',dimension:'Being',run:({a,b})=>a+b},{id:'multiply',inputs:{a:'number',b:'number'},output:'number',dimension:'Movement',run:({a,b})=>a*b}];
const results=[];
for(const [name,input] of [['fahrenheit','c'],['convert','temperature']]){
const path=name+'.mjs', cases=[{args:{[input]:100},out:212},{args:{[input]:-40},out:-40},{args:{[input]:0},out:32}];
const files=[{path:'package.json',content:'{"type":"module"}'},{path:'conversion.test.mjs',content:`import test from 'node:test'; import assert from 'node:assert/strict'; import { ${name} } from './${path}'; test('conversion',()=>{assert.equal(${name}(100),212);assert.equal(${name}(-40),-40);assert.equal(${name}(0),32);assert.ok(Math.abs(${name}(37)-98.6)<1e-9);});`}];
const assignment='Complete missing conversion module; preserve tests.';
const spec={name,types:{number:x=>typeof x==='number'},files:[{path:'probe.js',text:`import { ${name} } from './${path}';\n`+cases.map(c=>`assert(${name}(${c.args[input]}) === ${c.out});`).join('\n')}],materials:[{id:input,type:'number',value:100},{id:'ratio',type:'number',value:1.8},{id:'offset',type:'number',value:32}],operations,requirement:{name,path,params:[input],outType:'number',cases}};
const result=await session.complete({assignment,files,maxIterations:2},spec);
assert.equal(result.baseline.verified,false);
if(process.argv[3]) assert(result.dependencies.edges.some(e=>e.status==="missing-local"));
assert.equal(result.verified,true);
results.push(result.grown.steps.find(s=>s.step==='construct'));
}
assert.equal(results[1].recalled,true);
console.log(JSON.stringify(results,null,2));
