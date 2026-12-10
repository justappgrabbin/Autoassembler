import assert from 'node:assert/strict';
import {inspectWiring} from './server/swarmWiring.mjs';
const [r,bad]=inspectWiring([{path:'app.js',content:`
const save=document.getElementById('save');
save.addEventListener('click',()=>{});
document.querySelector('#result').textContent='Done';
document.querySelectorAll('.tab').forEach(el=>el.onclick=()=>{});
document.getElementById('unwired');
// document.getElementById('fake').onclick=()=>{};
`},{path:'bad.js',content:'const ='}]);
assert(r.ids.save.includes('handles-click'));
assert(r.ids.result.includes('filled-by-code'));
assert(r.classes.tab.includes('handles-click'));
assert.deepEqual(r.ids.unwired,['read-by-code']);
assert(!r.ids.fake);
assert(bad.error);
console.log('6 wiring checks passed',r);
