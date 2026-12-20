// Execute the same release example on both targets. Never use a cached web build.
import {execFileSync} from 'node:child_process'
import {readFileSync, existsSync, mkdirSync, mkdtempSync, rmSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const run=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',stdio:['ignore','pipe','inherit']})
const args=['--locked','--release','--example','helm_replay']
const dir=resolve(process.env.CARGO_TARGET_DIR||'target')
const tool=process.env.WASM_BINDGEN || (existsSync('target/setup/wasm-bindgen')?'target/setup/wasm-bindgen':'wasm-bindgen')
const reference=JSON.parse(readFileSync('reference/helm.json','utf8')).fixedSteps
const fields=['tick','mode','seated','speed','travel','orbitSpeed','heading','angle']
function compare(actual,expected,label) {
  fields.forEach((field,i)=>{
    const tolerance=i<3?0:1e-9
    assert.ok(Math.abs(actual[i]-expected[i])<=tolerance,
      `${label} ${field} · ${actual[i]} vs ${expected[i]}`)
  })
}
const native=JSON.parse(run('cargo',['run',...args]))
assert.equal(native.length,210*fields.length)
run('cargo',['build',...args,'--target','wasm32-unknown-unknown'])
mkdirSync(dir,{recursive:true})
const out=mkdtempSync(dir+'/helm-parity-')
try {
  run(tool,['--target','nodejs','--out-dir',out,dir+'/wasm32-unknown-unknown/release/examples/helm_replay.wasm'])
  const wasm=createRequire(import.meta.url)(out+'/helm_replay.js').replay()
  assert.equal(wasm.length,native.length)
  for(let i=0;i<native.length;i+=fields.length){
    compare(wasm.slice(i,i+fields.length),native.slice(i,i+fields.length),'Wasm tick '+native[i])
  }
  assert.deepEqual(reference.checkpoints.map(c=>c.tick),[42,90,210])
  for(const checkpoint of reference.checkpoints){
    const start=(checkpoint.tick-1)*fields.length
    const expected=fields.map(k=>k==='mode'?['manual','pilot'].indexOf(checkpoint.mode):Number(checkpoint[k]))
    for(const [name,values] of [['Native',native],['Wasm',wasm]]){
      compare(values.slice(start,start+fields.length),expected,name+' vs original '+checkpoint.tick)
    }
    console.log('PASS Finch',checkpoint.tick,checkpoint.mode,checkpoint.travel)
  }
  console.log('PASS 210 Native / Wasm ticks')
} finally {
  rmSync(out,{recursive:true,force:true})
}
