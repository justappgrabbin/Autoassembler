import { posix } from 'node:path';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isBuiltin } from 'node:module';

// Uses the original Unified V64 AST parser; never evaluates imported project code.
export async function createDependencyInspector(unifiedRoot) {
  const {inspectJavaScript}=await import(pathToFileURL(resolve(unifiedRoot,'source_ast.js')).href);
  return files=>{
    const paths=new Set(files.map(f=>posix.normalize(f.path)));
    const manifests=new Map(), edges=[], errors=[];
    for(const f of files.filter(f=>posix.basename(f.path)==='package.json')){
      try {const j=JSON.parse(f.content); manifests.set(posix.dirname(f.path),new Set(Object.keys({...j.dependencies,...j.devDependencies,...j.peerDependencies,...j.optionalDependencies})));}
      catch(e){errors.push({path:f.path,error:String(e.message)});}
    }
    for(const f of files.filter(f=>/\.(?:js|mjs|cjs|jsx|ts|tsx|mts|cts)$/.test(f.path))){
      let imports; try {imports=inspectJavaScript(f.content).imports;} catch(e){errors.push({path:f.path,error:String(e.message)});continue;}
      for(const specifier of imports){
        let status,target;
        if(specifier.startsWith('<dynamic') || specifier.startsWith('#')) status='unresolved-dynamic-or-alias';
        else if(isBuiltin(specifier)) status='builtin';
        else if(specifier.startsWith('.')){
          const base=posix.normalize(posix.join(posix.dirname(f.path),specifier));
          const candidates=[base,...['.js','.mjs','.cjs','.ts','.tsx','.jsx','.json','/index.js','/index.ts'].map(x=>base+x)];
          target=candidates.find(x=>paths.has(x)); status=target?(target===base?'resolved':'extension-or-index-candidate'):'missing-local';
        }else{
          const pkg=specifier.startsWith('@')?specifier.split('/').slice(0,2).join('/'):specifier.split('/')[0];
          let dir=posix.dirname(f.path); while(!manifests.has(dir)&&dir!=='.'&&dir!=='/') dir=posix.dirname(dir);
          status=manifests.get(dir)?.has(pkg)?'declared-package':'undeclared-package-or-alias';
        }
        edges.push({from:f.path,specifier,status,...(target?{target}:{})});
      }
    }
    return {edges,errors};
  };
}
