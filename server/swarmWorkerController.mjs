import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
export function createSwarmWorkerController(configPath,workerPath){
  let child=null, state={status:'idle',output:'',exitCode:null};
  return {
    status:()=>({configured:!!configPath,...state}),
    start(){
      if(!configPath)throw Error('SWARM_WORKER_CONFIG is not configured on the local host');
      if(child)throw Error('Worker already running');
      state={status:'running',output:'',exitCode:null};
      child=spawn(process.execPath,[resolve(workerPath),resolve(configPath)],{stdio:['ignore','pipe','pipe']});
      const append=b=>{state.output=(state.output+b.toString()).slice(-16000);};
      child.stdout.on('data',append);child.stderr.on('data',append);
      child.on('error',e=>{append(e.message);state.status='failed';});
      child.on('close',code=>{state.exitCode=code;state.status=state.status==='stopping'?'stopped':code===0?'completed':'failed';child=null;});
      return this.status();
    },
    stop(){if(child){state.status='stopping';child.kill('SIGTERM');}return this.status();}
  };
}
