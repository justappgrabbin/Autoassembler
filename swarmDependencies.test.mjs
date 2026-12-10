import assert from 'node:assert/strict';
import {createDependencyInspector} from './server/swarmDependencies.mjs';
const inspect=await createDependencyInspector(process.argv[2]);
const report=inspect([{path:'package.json',content:'{"dependencies":{"react":"1"}}'},{path:'src/a.js',content:"// import fake from 'fake';\nimport x from './b'; export {z} from './missing.js'; import('react'); import 'other'; import fs from 'node:fs';"},{path:'src/b.js',content:'export default 1;'}]);
console.log(report);
assert.equal(report.errors.length,0);
for(const [s,status] of [['./b','extension-or-index-candidate'],['./missing.js','missing-local'],['react','declared-package'],['other','undeclared-package-or-alias'],['node:fs','builtin']]) assert.equal(report.edges.find(e=>e.specifier===s)?.status,status);
assert(!report.edges.some(e=>e.specifier==='fake'));
