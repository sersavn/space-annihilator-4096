#!/usr/bin/env node
import {basename,resolve} from 'node:path'
import {existsSync,readFileSync,writeFileSync,mkdirSync,lstatSync,renameSync,mkdtempSync} from 'node:fs'
import {configure,catalog,execute} from './checks.mjs'
import {inspect,digest,defaults} from './sources.mjs'
import {assess,summarize,areas} from '../model.mjs'
import {scorecard,measure,reviewEvidence} from '../scoring/model.mjs'
import {navigation} from '../navigation.mjs'
import {aspirations} from '../aspirations.mjs'
import {comparisonData,revision} from '../comparison/index.mjs'
import {impact} from '../change/impact.mjs'
import {evaluateReview} from '../change/evaluate.mjs'
import {render} from '../render.mjs'

const configFile='quality-dashboard.json',out='.quality-dashboard'
const load=(file,fallback)=>existsSync(file)?JSON.parse(readFileSync(file,'utf8')):fallback
function save(file,obj){
  const tmp=out+'/'+file+'.'+process.pid+'.tmp'
  writeFileSync(tmp,typeof obj==='string'?obj:JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
  renameSync(tmp,out+'/'+file)
}
function directory(path){
  if(!existsSync(path))mkdirSync(path,{mode:0o700})
  if(!lstatSync(path).isDirectory())throw Error('Expected a local output directory at '+path)
}
function main([profile='scan',dir='.',...extra]){
  if(profile==='--version'){
    console.log(load(new URL('../package.json',import.meta.url)).version)
    return
  }
  if(['--help','-h'].includes(profile)){
    console.log('quality-dashboard [init|scan|check] [project-directory]\nscan inspects sources. Only check executes commands from trusted quality-dashboard.json.')
    return
  }
  if(extra.length||!['init','scan','check'].includes(profile))throw Error('See quality-dashboard --help')
  process.chdir(dir)
  const name=basename(process.cwd())
  if(profile==='init'){
    writeFileSync(configFile,JSON.stringify({name,...defaults},null,2)+'\n',{flag:'wx'})
    console.log(resolve(configFile))
    return
  }
  if(profile==='check'&&!existsSync(configFile))throw Error('Run init and configure checks first.')
  const config=configure(load(configFile,{}))
  if(profile==='check'&&!config.checks.length)throw Error('No commands configured. Add checks or use scan.')
  const {signature,structure,map,graph,languages,measurements}=inspect(config)
  directory(out)
  if(!existsSync(out+'/.gitignore'))save('.gitignore','*\n')
  directory(out+'/logs')
  const logs=mkdtempSync(out+'/logs/run-').slice(out.length+1)
  const rules=catalog(config,structure)
  const runs={}
  function add(id,run,output){
    runs[id]=run
    save(logs+'/'+id+'.txt',output)
  }
  for(const [id,metric,command] of [['size','fileLines','Размер файлов'],['imports','dependencies','Связность'],['architecture',null,'Границы и циклы']]){
    if(id==='imports'&&!structure.parsed||id==='architecture'&&!structure.parsed&&!config.layers.length)continue
    const findings=metric?measurements[metric].issues:graph.issues
    add(id,{command,tests:[],ms:0,status:!metric&&findings.length?'fail':'pass'},JSON.stringify(findings,null,2))
  }
  if(profile==='check'){
    for(const check of config.checks){
      const {output,run}=execute(check)
      add(check.id,run,output)
    }
    if(inspect(config).signature!==signature||digest(JSON.stringify(configure(load(configFile,{}))))!==digest(JSON.stringify(config)))
      throw Error('Sources or configuration changed during checks. Repeat with generated files excluded.')
  }
  const time=new Date().toISOString(),mode=profile==='scan'?'fast':'full'
  const history=load(out+'/history.json',[])
  const base=load(out+'/baseline-'+profile+'.json',null)
  const diff=impact(base?.map,map)
  const review=evaluateReview(load(out+'/feedback.json',{}),signature,rules,[])
  const change={signature,from:base?.signature,diff,beforeStructure:base?.structure,review,cases:[]}
  const items=assess(rules,runs,false,reviewEvidence(review.accepted)).map(item=>measure(item,{measurements}))
  const stats=summarize(items,runs)
  const previous=history.filter(h=>h.mode===mode).at(-1)
  const goals=aspirations(items,previous)
  const nav=navigation(items,goals,{product:false})
  const scoring=scorecard(items,nav,{measurements})
  scoring.version=digest(JSON.stringify([scoring.version,config,profile]))
  const refs=profile==='check'?revision():{}
  const snapshot={time,mode,signature,structure,stats,scoring}
  history.push({...snapshot,verifiedCommit:refs.clean?refs.head:undefined,levels:Object.fromEntries(items.map(i=>[i.id,i.level]))})
  const data={...snapshot,portable:true,profile,project:String(config.name||name),languages,graph,measurements,logs,runs,
    change,items,areas,goals,navigation:nav,history:history.slice(-50),previous:previous?.scoring.version===scoring.version?previous:undefined,
    ...comparisonData(history,snapshot,refs)}
  const html=render(data)
  save('catalog.json',rules)
  save('review-request.json',{reviews:[{signature,author:'',reviewer:'',verdict:'',lens:'correctness',evidence:'',findings:[]}]})
  save('summary.json',data)
  save('index.html',html)
  save('baseline-'+profile+'.json',{map,signature,structure})
  save('history.json',history.slice(-100))
  const {quality,coverage}=scoring.scores.overview
  console.log(resolve(out,'index.html'),'\nFiles',structure.files,'Quality',quality?.toFixed(2)??'—','Coverage',coverage.toFixed(2)+'%')
  for(const [id,run] of Object.entries(runs)){
    if(run.status==='fail')console.error('FAIL',id,resolve(out,logs,id+'.txt'))
  }
  for(const issue of review.issues)console.error(issue)
  if(stats.errors||stats.failed||review.issues.length)process.exitCode=1
}
try{main(process.argv.slice(2))}catch(error){console.error(error.message);process.exitCode=2}
