import {readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync, statSync} from 'node:fs'
import {homedir} from 'node:os'
import {delimiter,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {analyze} from './analysis.mjs'
import {render} from './render.mjs'

const read = path => readFileSync(path,'utf8')
const config = JSON.parse(read('quality.json'))
const files = new Map()
function scan(dir) {
  for (const entry of readdirSync(dir,{withFileTypes:true})) {
    const path = dir+'/'+entry.name
    if (entry.isDirectory() && !['node_modules','.git','dist','target'].includes(entry.name)) scan(path)
    if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(path)) files.set(path,read(path))
  }
}
for (const dir of config.roots) scan(dir)
const result = analyze(files,config)
const {issues,warnings,modules} = result
for (const i of [...issues,...warnings]) console.log(i.file+':'+i.line,i.rule,i.detail)
console.log(modules.length,'files,',issues.length,'violations,',warnings.length,'warnings')
if (issues.length) process.exitCode = 1

function run({name,command:[cmd,...args],timeout=120000}) {
  const env = {...process.env}
  if (cmd === 'cargo') env.PATH += delimiter + join(env.CARGO_HOME || join(homedir(),'.cargo'),'bin')
  const r = spawnSync(cmd,args,{env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout})
  const ok = r.status === 0 && !r.error
  const output = [r.stdout,r.stderr,r.error?.message,r.signal].filter(Boolean).join('\n').trim().slice(-6000)
  console.log(ok?'PASS':'FAIL',name)
  if (!ok) { console.error(output); process.exitCode = 1 }
  return {name,ok,output}
}

if (!process.argv.includes('--architecture')) {
  const checks = config.checks.map(run)
  const dir = 'reports/quality'
  mkdirSync(dir,{recursive:true})
  const log = dir+'/history.json'
  const history = existsSync(log) ? JSON.parse(read(log)) : []
  const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,12)
  const inputs = [...files]
  function include(path) {
    if (statSync(path).isDirectory()) {
      for (const child of readdirSync(path).sort()) include(path+'/'+child)
    } else inputs.push([path,read(path)])
  }
  for (const path of config.sourceInputs ?? []) include(path)
  const summary = {date:new Date().toISOString(), source:hash(inputs), profile:hash(config),
    files:files.size, lines:modules.reduce((n,m)=>n+m.lines,0), edges:result.edges.length,
    issues:issues.length, warnings:warnings.length, failed:checks.filter(c=>!c.ok).length}
  const recent = [summary,...history].slice(0,50)
  const data = {summary,...result,checks}
  const html = render(config,data,recent)
  for (const [file,value] of [['history',recent],['latest',data]])
    writeFileSync(dir+'/'+file+'.json',JSON.stringify(value,null,2)+'\n')
  writeFileSync(dir+'/index.html',html)
  console.log(dir+'/index.html')
}
