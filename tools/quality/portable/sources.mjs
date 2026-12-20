import {readdirSync,readFileSync} from 'node:fs'
import {posix as path} from 'node:path'
import {createHash} from 'node:crypto'
import {record} from '../change/impact.mjs'

export const digest=input=>createHash('sha256').update(input).digest('hex').slice(0,16)
export const defaults={
  roots:['.'],exclude:['node_modules','vendor','target','build','dist','coverage','__pycache__','venv','out','bin','obj','generated','third_party'],
  extensions:'js jsx ts tsx mjs cjs mts cts vue svelte py rs go c h cpp hpp cc cs java kt kts scala rb php swift dart lua sql sh ps1 html css scss ex exs erl hs fs r zig clj pl groovy m mm sol'.split(' '),
  limits:{fileLines:300,dependencies:8},layers:[],checks:[]
}
const supported=/\.(?:[cm]?[jt]sx?|py|rs)$/
function dependencies(file,text,files,roots){
  const found=new Map()
  const dir=path.dirname(file)
  function resolve(base,suffixes,line){
    for(const suffix of suffixes){
      const to=path.normalize(base+suffix)
      if(files.has(to)){
        if(!found.has(to))found.set(to,{from:file,to,line})
        return true
      }
    }
  }
  text.split('\n').forEach((row,n)=>{
    const line=n+1
    if(file.endsWith('.py')){
      const match=row.match(/^\s*(?:from\s+([.\w]+)\s+import\s+(\w+)|import\s+([\w.]+))/)
      if(!match)return
      const name=match[1]||match[3], dots=name.match(/^\.*/)[0].length
      const bases=dots?[path.join(dir,'../'.repeat(dots-1))]:[...roots,'src',dir]
      for(const root of bases){
        const base=path.join(root,name.slice(dots).replaceAll('.','/'))
        if(match[2] && resolve(path.join(base,match[2]),['.py','/__init__.py'],line))break
        if(resolve(base,['.py','/__init__.py'],line))break
      }
    }else if(file.endsWith('.rs')){
      const m=row.match(/^\s*(?:pub\s+)?(?:mod\s+(\w+)\s*;|use\s+crate::(\w+))/)
      if(!m)return
      const root=roots.filter(r=>file.startsWith(r+'/')).sort((a,b)=>b.length-a.length)[0]
      const base=m[1]?dir:file.includes('src/')?file.slice(0,file.lastIndexOf('src/')+3):root||'.'
      resolve(path.join(base,m[1]||m[2]),['.rs','/mod.rs'],line)
    }else if(!/^\s*(?:\/\/|\*)/.test(row)){
      for(const m of row.matchAll(/(?:\b(?:import|export)\s+(?:[^;]*?\s+from\s*)?|\b(?:require|import)\s*\(\s*)['"](\.[^'"]+)['"]/g)){
        const name=path.join(dir,m[1])
        const suffixes=['.ts','.tsx','.js','.jsx','.mjs','.cjs','.mts','.cts']
        if(!resolve(name,['',...suffixes,...suffixes.map(s=>'/index'+s)],line) && name.endsWith('.js'))
          resolve(name.slice(0,-3),['.ts','.tsx'],line)
      }
    }
  })
  return [...found.values()]
}

export function inspect(config){
  const sources=new Map(), languages=Object.create(null)
  const {roots,exclude,extensions,layers,limits}=config
  const skip=new Set(exclude), types=new Set(extensions)
  function walk(dir){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const file=path.join(dir,entry.name)
      if(entry.name.startsWith('.')||skip.has(entry.name)||skip.has(file))continue
      if(entry.isDirectory()){
        if(roots.some(r=>r==='.'||r===file||file.startsWith(r+'/')||r.startsWith(file+'/')))walk(file)
      }else if(entry.isFile() && types.has(path.extname(file).slice(1).toLowerCase()) &&
        roots.some(r=>r==='.'||r===file||file.startsWith(r+'/'))){
        const text=readFileSync(file,'utf8')
        if(!text.includes('\0'))sources.set(file,text)
      }
    }
  }
  walk('.')
  if(!sources.size)throw Error('No source files found. Check roots, extensions and exclude.')
  const map={hashes:Object.create(null),lines:Object.create(null),imports:Object.create(null),tests:[]}
  const graph={modules:[],edges:[],warnings:[],issues:[],layers}
  const owners=new Map()
  let parsed=0, lines=0
  for(const file of [...sources.keys()].sort()){
    const text=sources.get(file)
    const ext=path.extname(file)
    languages[ext]=(languages[ext]??0)+1
    const count=text?text.split('\n').length-Number(text.endsWith('\n')):0
    record(map,file,Buffer.from(text))
    map.lines[file]=count
    lines+=count
    if(/(?:^|[/. _-])(?:tests?|spec)(?:[/. _-]|$)/i.test(file))map.tests.push(file)
    const layer=layers.find(l=>file.startsWith(l.prefix))
    owners.set(file,layer)
    if(layers.length&&!layer)graph.issues.push({file,line:1,rule:'unclassified',detail:'Файл без слоя'})
    const edges=supported.test(file)?dependencies(file,text,sources,roots):null
    if(edges)parsed++
    map.imports[file]=(edges||[]).map(e=>e.to)
    for(const edge of edges||[])graph.edges.push(edge)
    graph.modules.push({file,layer:layer?.name||'—',lines:count,dependencies:edges?.length??'—'})
    for(const [rule,value] of [['fileLines',count],['dependencies',edges?.length]]){
      if(value>=limits[rule])graph.warnings.push({file,line:1,rule,value,detail:value+' ≥ '+limits[rule]})
    }
  }
  const active=new Set(),done=new Set()
  const edgesBySource=new Map()
  for(const edge of graph.edges){
    const {from,to,line}=edge,a=owners.get(from),b=owners.get(to)
    if(a&&b&&a!==b&&!a.allow.includes(b.name))graph.issues.push({file:from,line,rule:'boundary',detail:to})
    if(!edgesBySource.has(from))edgesBySource.set(from,[])
    edgesBySource.get(from).push(edge)
  }
  // Iterative DFS also handles long import chains in generated projects.
  for(const start of sources.keys()){
    if(done.has(start))continue
    const stack=[{file:start,index:0}]
    while(stack.length){
      const frame=stack.at(-1), file=frame.file
      active.add(file)
      const edge=edgesBySource.get(file)?.[frame.index++]
      if(!edge){
        stack.pop()
        active.delete(file)
        done.add(file)
      }else if(active.has(edge.to)){
        graph.issues.push({file,line:edge.line,rule:'cycle',detail:edge.to})
      }else if(!done.has(edge.to))stack.push({file:edge.to,index:0})
    }
  }
  const measurements={}
  const structure={files:sources.size,parsed,lines,edges:graph.edges.length,issues:graph.issues.length,warnings:graph.warnings.length}
  for(const metric of ['fileLines','dependencies']){
    const issues=graph.warnings.filter(w=>w.rule===metric)
    const total=metric==='fileLines'?sources.size:parsed
    structure[metric]=issues.length
    measurements[metric]={total,within:total-issues.length,limit:limits[metric],issues}
  }
  const signature=digest(JSON.stringify([config,map.hashes]))
  return {structure,languages,graph,map,signature,measurements}
}
