import {spawnSync} from 'node:child_process'
import {closeSync,openSync,readFileSync,appendFileSync} from 'node:fs'
import {env} from '../../quality-kit/architecture.mjs'

// Retain complete test output, including diagnostics if the process times out.
export function execute([cmd,...args],file,timeout=120000){
  const fd=openSync(file,'w')
  let proc
  try{
    proc=spawnSync(cmd==='node'?process.execPath:cmd,args,{env,stdio:['ignore',fd,fd],timeout})
  }finally{closeSync(fd)}
  if(proc.error||proc.signal) appendFileSync(file,'\n'+(proc.error?.message??proc.signal))
  return {ok:!proc.error && proc.status===0,output:readFileSync(file,'utf8')}
}
