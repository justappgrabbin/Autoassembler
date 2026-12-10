import {readdir,lstat,readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,relative,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const excluded=new Set(['node_modules','.git','dist','build','coverage','.gradle']);
const allowed=/\.(?:[cm]?[jt]sx?|json|html|css|py|md|txt|xml|gradle|properties)$/i;
export async function discoverProject(root){
 root=resolve(root); if(!(await lstat(root)).isDirectory())throw Error('Expected authorized project directory');
 const files=[];let total=0;
 async function visit(dir){
  for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
   if(entry.name.startsWith('.')||excluded.has(entry.name)||/^(?:secrets?|credentials?|local\.properties)(?:\.|$)/i.test(entry.name))continue;
   const path=join(dir,entry.name);
   if(entry.isSymbolicLink())continue;
   if(entry.isDirectory()){await visit(path);continue;}
   if(!entry.isFile()||!allowed.test(entry.name))continue;
   const stat=await lstat(path);if(stat.size>1024*1024)throw Error('Source file exceeds intake limit: '+relative(root,path));
   total+=stat.size;if(total>16*1024*1024||files.length>=2000)throw Error('Project exceeds intake limit');
   files.push({path:relative(root,path).split('\\').join('/'),content:await readFile(path,'utf8')});
  }
 }
 await visit(root);if(!files.length)throw Error('No supported source files');
 const id='project-'+createHash('sha256').update(root).update(JSON.stringify(files)).digest('hex').slice(0,24);
 return {id,specKey:null,input:{assignment:'Repair existing project to pass its existing tests without deleting files.',files,maxIterations:5}};
}
export async function exportVerifiedJob(job,outputRoot){
 if(job.status!=='verified')return null;
 const files=job.result?.verification?.finalFiles??job.result?.baseline?.finalFiles;
 if(!Array.isArray(files))throw Error('No verified output files');
 const original=new Map(job.input.files.map(f=>[f.path,f.content]));
 if([...original.keys()].some(p=>!files.some(f=>f.path===p)))throw Error('Verified result removed source file');
 const out=join(resolve(outputRoot),job.id+'.json');
 await mkdir(resolve(outputRoot),{recursive:true});
 const payload=JSON.stringify({id:job.id,files,receipt:job.result?.verification?.receipt??job.result?.baseline?.receipt},null,2);
 try{await writeFile(out,payload,{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST'||await readFile(out,'utf8')!==payload)throw e;}
 return out;
}
