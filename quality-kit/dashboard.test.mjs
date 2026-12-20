import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scanRust,rustAnalysis} from './architecture.mjs'
import {impact,sourceMap} from '../tools/quality/change/impact.mjs'
import {assess} from '../tools/quality/model.mjs'
import {measure,aggregate} from '../tools/quality/scoring/model.mjs'
import {readRust} from '../tools/quality/collect.mjs'
import {comparisonData} from '../tools/quality/comparison/index.mjs'
import {evaluateReview,testHash} from '../tools/quality/change/review.mjs'

test('Rust boundaries, host clock and World fields',()=>{
  const dir=mkdtempSync(join(tmpdir(),'fleet-'))
  const file=join(dir,'simulation.rs')
  try{
    const src='use space_view::{render::Renderer as View}; struct World {pub(crate) tick:u64}\nfn f(){std::time::Instant::now();} // wgpu::Device'
    writeFileSync(file,src)
    const facts=scanRust([file])
    const name='game/ships/simulation.rs', other='engine/presentation/rendering/render.rs'
    const result=rustAnalysis(new Map([[name,src],[other,'']]),new Map([[name,facts.get(file)],[other,[]]]))
    assert.deepEqual(result.issues.map(i=>i.rule).sort(),['boundary','exposed','host-api'])
    assert.equal(result.edges[0].to,other)
    writeFileSync(file,'fn broken(')
    assert.equal(scanRust([file]).get(file)[0].kind,'syntax')
  }finally{rmSync(dir,{recursive:true,force:true})}
})
test('Rust failures and ignored tests are distinct',()=>{
  assert.deepEqual(readRust('test a ... ok\ntest b ... FAILED\ntest c ... ignored, reason').map(t=>t.status),['pass','fail','skip'])
})
test('stale and unmatched evidence cannot earn credit',()=>{
  const rule={id:'ABC-01',area:'testing',level:2,suite:'rust',test:'a',weight:10,priority:1,title:'check'}
  const runs={rust:{status:'pass',tests:[{name:'a',status:'pass'}]}}
  const [item]=assess([rule],runs,true)
  assert.equal(item.status,'stale')
  assert.equal(aggregate([measure(item,{})]).quality,null)
  assert.equal(assess([{...rule,test:'missing'}],runs)[0].status,'unmatched')
  assert.equal(assess([rule],{})[0].status,'pending')
})
test('impact follows removed edges to inline tests',()=>{
  const before={hashes:{a:'1',b:'1'},imports:{b:['a']},lines:{}}
  assert.deepEqual(impact(before,{hashes:{b:'1'},imports:{},lines:{},tests:['b']}).tests,['b'])
})
test('a different scoring model cannot supply a comparison',()=>{
  const row={verifiedCommit:'base',mode:'full',scoring:{version:'1',scores:{}}}
  assert.equal(comparisonData([row],{mode:'full',scoring:{version:'2'}},{head:'base'}).comparison,undefined)
})
test('a reviewer must be independent of the author',()=>{
  assert.throws(()=>evaluateReview({reviews:[{author:'me',reviewer:'me',lens:'architecture',signature:'a',verdict:'approve',evidence:'test',findings:[]}]},'a',[],[]),/distinct/)
})

test('Rust regression evidence requires a unique unchanged test body',()=>{
  const hash=bodies=>testHash(sourceMap({edges:[],testSources:{'engine/core/time/timing/ticks':bodies}}),'engine/core/time/timing.rs','timing::ticks')
  const body='fn ticks(){ assert_eq!(clock(),60); }'
  assert.ok(hash([body]))
  assert.notEqual(hash([body]),hash([body.replace('60','30')]))
  assert.equal(hash([body,body]),undefined)
  assert.equal(hash([]),undefined)
})

import {spawnSync} from 'node:child_process'
import {readFileSync,existsSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'

function project(t){
  const cwd=mkdtempSync(join(tmpdir(),'quality-cli-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const put=(file,data)=>writeFileSync(join(cwd,file),typeof data==='string'?data:JSON.stringify(data))
  const run=(mode,code=0)=>{
    const result=spawnSync(process.execPath,[resolve('tools/quality/portable/cli.mjs'),mode],{cwd,encoding:'utf8'})
    assert.equal(result.status,code,result.stderr+result.stdout)
    if(code!==2&&mode!=='init')return JSON.parse(readFileSync(join(cwd,'.quality-dashboard/summary.json')))
  }
  return {cwd,put,run}
}
test('portable scan keeps foreign commands dormant and skips unsupported dependencies',t=>{
  const {cwd,put,run}=project(t)
  put('main.go','package main')
  run('init')
  run('init',2)
  put('quality-dashboard.json',{name:'</script><h1>foreign</h1>',checks:[{id:'build',area:'testing',
    command:['node','-e',"require('fs').writeFileSync('ran','1');process.exit(1)"]}]})
  const data=run('scan')
  assert.equal(data.structure.parsed,0)
  assert.equal(data.items.find(i=>i.suite==='build').score,null)
  assert.equal(data.items.find(i=>i.id==='DEP-01').score,null)
  assert.equal(existsSync(join(cwd,'ran')),false)
  assert.doesNotMatch(readFileSync(join(cwd,'.quality-dashboard/index.html'),'utf8'),/<h1>foreign|Space Annihilator|Геймплей/)
  assert.equal(run('check',1).stats.errors,1)
  assert.equal(existsSync(join(cwd,'ran')),true)
})
test('portable checks catch Python cycles, layer violations and deleted edges',t=>{
  const {cwd,put,run}=project(t)
  mkdirSync(join(cwd,'vendor'))
  put('vendor/skip.py','pass')
  put('quality-dashboard.json',{layers:[{name:'domain',prefix:'core',allow:[]},{name:'tests',prefix:'test',allow:['domain']}]})
  put('core.py','import test_app')
  put('test_app.py','from core import foo')
  const first=run('scan',1)
  assert.equal(first.structure.files,2)
  assert.deepEqual(first.graph.issues.map(i=>i.rule).sort(),['boundary','cycle'])
  put('core.py','foo=1')
  const next=run('scan')
  assert.deepEqual(next.change.diff.tests,['test_app.py'])
  assert.equal(next.previous.signature,first.signature)
})
test('portable JSON adapter rejects empty output and skipped tests',t=>{
  const {put,run}=project(t)
  put('core.ts','export const n=1')
  put('test.ts',"import {n} from './core.js'")
  for(const [status,code] of [['skip',1],['pass',0],['fail',1],['empty',1]]){
    const tests=status==='empty'?[]:[{name:'unit',status}]
    put('quality-dashboard.json',{checks:[{id:'unit',area:'testing',format:'json',
      command:['node','-e','console.log(JSON.stringify('+JSON.stringify({tests})+'))']}]})
    const report=run('check',code)
    assert.equal(report.structure.edges,1)
    assert.equal(report.stats.errors,code)
  }
})

test('Flight and Crew must exist with private fields, snapshots can be public',()=>{
  const dir=mkdtempSync(join(tmpdir(),'owner-'))
  try {
    const files=['flight','crew','sortie','inertia'].map(name=>join(dir,name+'.rs'))
    const src=['struct Flight {pub(crate) yaw:f64} pub struct Snapshot {pub yaw:f64}','struct Crew {pub seated:bool}',
      'struct Sortie {pub(crate) motion:Inertia}', 'struct Inertia {pub cruise:DVec3}']
    files.forEach((file,i)=>writeFileSync(file,src[i]))
    const facts=scanRust(files)
    const paths=['game/ships/flight.rs','game/crew/crew.rs','game/ships/sortie.rs','engine/simulation/physics/inertia.rs']
    const scan=()=>rustAnalysis(new Map(paths.map((p,i)=>[p,src[i]])),new Map(paths.map((p,i)=>[p,facts.get(files[i])])))
    assert.deepEqual(scan().issues.map(i=>[i.rule,i.detail]),[['exposed','Flight'],['exposed','Crew'],
      ['exposed','Sortie'],['exposed','Inertia']])
    facts.set(files[0],[])
    assert.equal(scan().issues[0].rule,'missing-owner')
  } finally {rmSync(dir,{recursive:true,force:true})}
})
