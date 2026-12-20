import {readFileSync, readdirSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {posix,delimiter,join} from 'node:path'
import {homedir} from 'node:os'
import {analyze} from './analysis.mjs'
import {cycles} from './graph.mjs'

export const read = path => readFileSync(path,'utf8')
export const config = JSON.parse(read('quality.json'))
export const env = {...process.env,PATH:process.env.PATH+delimiter+join(process.env.CARGO_HOME || join(homedir(),'.cargo'),'bin')}
const scanner = ['--manifest-path','tools/rust-scan/Cargo.toml','--target-dir','target/scanner']
function files(dir,pattern) {
  return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    const path=dir+'/'+entry.name
    if(entry.isDirectory() && !['node_modules','.git','dist','target'].includes(entry.name)) return files(path,pattern)
    return entry.isFile() && pattern.test(path) ? [path] : []
  }).sort()
}

export function scanRust(paths) {
  const scan=spawnSync('cargo',['run','--quiet','--locked',...scanner,'--',...paths],
    {env,stdio:["ignore","pipe","pipe"],encoding:'utf8',maxBuffer:32*1024*1024,timeout:600000})
  if(scan.status!==0) throw Error(scan.error?.message || scan.stderr || 'Rust scan failed')
  const facts=new Map()
  let current
  for(const row of scan.stdout.trimEnd().split('\n')){
    const [kind,line,value]=row.split('\t')
    if(kind==='file') {current=[]; facts.set(value,current)}
    else current.push({kind,line:Number(line),value})
  }
  return facts
}

// The public module name is the file stem, independent of its #[path] directory.
// Nested packages must match before their parent.
const crates = new Map([
  ['annihilator_engine','engine/platform'], ['space_view','engine/presentation'],
  ['space_core','engine'], ['space_game','game']
])
function packageOf(file) {
  return [...crates.values()].find(dir=>file.startsWith(dir+'/'))
}

function moduleIndex(sources) {
  const index=new Map()
  for(const file of sources.keys()) {
    const key=packageOf(file)+'/'+posix.basename(file)
    if(index.has(key)) throw Error('Ambiguous module: '+index.get(key)+' and '+file)
    index.set(key,file)
  }
  return index
}

function dependency(file,path,index) {
  const [root,next]=path.split('::')
  const dir=crates.get(root) ?? packageOf(file)
  const name=crates.has(root) || ['crate','super','self'].includes(root) ? next : root
  const module=index.get(dir+'/'+name+'.rs')
  if(module) return module
  if(crates.has(root) || root==='super' && file==='engine/platform/browser/browser.rs')
    return index.get(dir+'/lib.rs')
  return null
}

export function rustAnalysis(sources,facts,rules=config){
  const edges=[],issues=[],warnings=[],modules=[],tests=[],testSources={}
  const index=moduleIndex(sources)
  const layers=new Map([...sources.keys()].map(f=>[f,rules.rustLayers.find(l=>new RegExp(l.match).test(f))]))
  for(const [file,source] of sources){
    const layer=layers.get(file)
    const report=(line,rule,detail)=>issues.push({file,line,rule,detail})
    const warn=(rule,value,line=1)=>{
      const limit=rules.limits[rule]
      if(value>=limit) warnings.push({file,line,rule,detail:value+' ≥ '+limit})
    }
    if(!layer) report(1,'unclassified','Missing Rust layer')
    const owner={world:'World',world3d:'World3d',blueprint:'Blueprint',flight:'Flight',crew:'Crew',interior:'Interior',sortie:'Sortie',inertia:'Inertia',movement:'Body'}[layer?.name]
    if(owner && !facts.get(file).some(f=>f.kind==='owner' && f.value===owner)) report(1,'missing-owner',owner)
    const deps=new Set(), unique=new Set()
    for(const {kind,line,value} of facts.get(file)){
      if(kind==='function') warn('functionLines',Number(value),line)
      if(kind==='test') {
        tests.push(file)
        const end=facts.get(file).find(f=>f.kind==='end' && f.line>=line && f.value===value)
        const key=file.slice(0,-3)+'/'+value
        if(end) testSources[key]=(testSources[key]??[]).concat(source.split('\n').slice(line-1,end.line).join('\n'))
      }
      if(kind==='syntax'||kind==='exposed') report(line,kind,value)
      if(!['use','path','asset'].includes(kind)) continue
      const to=kind==='asset'?posix.normalize(posix.join(posix.dirname(file),value)):dependency(file,value,index)
      if(to && to!==file && !unique.has(to)){
        unique.add(to)
        edges.push({from:file,file,line,to})
        const target=layers.get(to)
        if(target && layer && target!==layer && !layer.allow.includes(target.name)) report(line,'boundary',to)
      }
      if(to || kind==='use') deps.add(to??value.split('::').slice(0,2).join('::'))
      if(layer?.pure && /^(wgpu|winit|web_sys|wasm_bindgen|web_time|rand|js_sys|std::(fs|env|net|process|time::(Instant|SystemTime)))(::|$)/.test(value))
        report(line,'host-api',value)
    }
    const lines=source.trimEnd().split(/\r?\n/).length
    warn('fileLines',lines)
    warn('dependencies',deps.size)
    modules.push({file,layer:layer?.name??'?',lines,dependencies:deps.size})
  }
  cycles(edges,'cycle',(file,line,rule,detail)=>issues.push({file,line,rule,detail}))
  return {modules,edges,issues,warnings,testSources,tests:[...new Set(tests)]}
}

export function architecture(){
  const js=config.roots.flatMap(dir=>files(dir,/\.[cm]?[jt]sx?$/))
  const paths=['engine','game'].flatMap(root=>files(root,/\.rs$/)).filter(f=>!f.startsWith('game/examples/'))
  const sources=paths=>new Map(paths.map(path=>[path,read(path)]))
  const result=analyze(sources(js),config)
  const rust=rustAnalysis(sources(paths),scanRust(paths))
  for(const key of Object.keys(result)) result[key].push(...rust[key])
  const {modules,edges,issues,warnings}=result
  const counts=Object.fromEntries(Object.keys(config.limits).map(k=>[k,warnings.filter(w=>w.rule===k).length]))
  const summary={...counts,files:modules.length,rust:paths.length,lines:modules.reduce((n,m)=>n+m.lines,0),
    edges:edges.length,issues:issues.length,warnings:warnings.length}
  const rows=modules.map(m=>({...m,incoming:[...new Set(edges.filter(e=>e.to===m.file).map(e=>e.from))],
    outgoing:[...new Set(edges.filter(e=>e.from===m.file).map(e=>e.to))]}))
  const structure={summary,limits:Object.fromEntries(Object.entries(config.limits).map(([k,v])=>[k,[v]])),
    issues:warnings.map(w=>({...w,metric:w.rule,value:parseInt(w.detail,10)}))}
  return {...result,rows,structure,tests:rust.tests,testSources:rust.testSources}
}

export function printArchitecture({issues,warnings,structure}){
  for(const i of [...issues,...warnings]) console.log(i.file+':'+i.line,i.rule,i.detail)
  const s=structure.summary
  console.log(s.files,'files,',s.rust,'Rust,',s.issues,'violations,',s.warnings,'warnings')
}
