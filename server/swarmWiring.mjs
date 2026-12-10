import {readWiring} from './ast_reader-1.mjs';
// Report static wiring evidence per source file, without executing project code.
export function inspectWiring(files) {
  return files.filter(f=>/\.(?:js|mjs|cjs)$/.test(f.path)).map(f=>{
    const r=readWiring(f.content);
    const plain=m=>Object.fromEntries([...m].map(([k,v])=>[k,[...v].sort()]));
    return {path:f.path,ids:plain(r.ids),classes:plain(r.classes),...(r.error?{error:r.error}:{})};
  });
}
