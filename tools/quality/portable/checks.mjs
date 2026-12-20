import {openSync,closeSync,mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {areas,readTap} from '../model.mjs'
import {defaults} from './sources.mjs'

export function configure(input){
  for(const key of Object.keys(input))if(key!=='name'&&!Object.hasOwn(defaults,key))throw Error('Unknown option '+key)
  const c={...defaults,...input,limits:{...defaults.limits,...input.limits}}
  for(const key of ['roots','extensions','exclude']){
    if(!Array.isArray(c[key])||c[key].some(x=>typeof x!=='string'||!x))throw Error('Invalid '+key)
  }
  c.roots=c.roots.map(r=>r.replace(/^\.\//,'').replace(/\/$/,'')||'.')
  for(const key of Object.keys(defaults.limits))
    if(!Number.isSafeInteger(c.limits[key])||c.limits[key]<1)throw Error('Invalid '+key)
  if(!c.roots.length||!c.extensions.length)throw Error('Missing roots or extensions')
  const names=new Set(c.layers.map(l=>l.name))
  for(const l of c.layers){
    if(names.size!==c.layers.length||typeof l.name!=='string'||!l.name||typeof l.prefix!=='string'||
      !Array.isArray(l.allow)||l.allow.some(n=>!names.has(n)))throw Error('Invalid layer')
  }
  const ids=new Set(['size','imports','architecture'])
  for(const check of c.checks){
    const {id,command,area,format='exit',timeout=120000,weight=5}=check
    if(typeof id!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(id)||id in Object.prototype||ids.has(id)||
       typeof area!=='string'||!Object.hasOwn(areas,area)||(check.title!=null&&typeof check.title!=='string')||!Array.isArray(command)||!command.length||command.some(s=>typeof s!=='string'||!s)||
       !['exit','tap','json'].includes(format)||!Number.isSafeInteger(timeout)||timeout<=0||
       !Number.isFinite(weight)||weight<=0)throw Error('Invalid or duplicate check '+id)
    ids.add(id)
  }
  return c
}

export function catalog(config,{parsed,files}){
  const rules=[]
  const add=(id,area,title,proof,weight=5)=>{
    const level=proof.suite?2:proof.manual?1:0
    rules.push({id,area,title,level,priority:weight>10?10:Math.ceil(weight),weight,...proof,
      target:2,action:proof.next||proof.manual||'Проверьте журнал и повторите запуск.'})
  }
  add('SIZE-01','static','Размер исходных файлов',{suite:'size',metric:'fileLines'})
  add('DEP-01','architecture','Количество локальных зависимостей',parsed?{suite:'imports',metric:'dependencies'}:{next:'Подключите проверку связности для вашего языка.'})
  add('ARC-01','architecture','Циклы в распознанных импортах и границы заданных слоёв',
    parsed||config.layers.length?{suite:'architecture'}:{next:'Подключите анализ зависимостей для используемого языка.'},8)
  if(!config.layers.length)add('ARC-02','architecture','Разрешённые связи между слоями',{next:'Опишите layers в quality-dashboard.json.'})
  if(parsed<files)add('DEP-02','architecture','Проверка импортов всех языков проекта',{next:'Дополните анализ проверкой импортов для остальных файлов.'})
  for(const [i,c] of config.checks.entries())add('CMD-'+(i+1),c.area,c.title||c.id,{suite:c.id},c.weight)
  for(const [area,title] of Object.entries(areas)){
    if(['manual','architecture'].includes(area)||config.checks.some(c=>c.area===area))continue
    add('GAP-'+(rules.length+1),area,title,{next:'Добавьте команду для раздела '+area+' в quality-dashboard.json.'})
  }
  add('REV-01','manual','Независимое ревью',{manual:'Заполните шаблон review-request.json и сохраните в feedback.json.'})
  return rules
}

export function execute(check){
  const {command:[binary,...args],format,timeout=120000,id}=check
  const start=Date.now()
  const dir=mkdtempSync(join(tmpdir(),'quality-run-'))
  const files=['stdout','stderr'].map(name=>join(dir,name))
  const fds=[]
  let proc
  try{
    for(const file of files)fds.push(openSync(file,'wx'))
    proc=spawnSync(binary,args,{timeout,stdio:['ignore',...fds]})
    for(const [i,file] of files.entries()){
      const stream=i?'stderr':'stdout'
      if(statSync(file).size>16*1024*1024)proc.error=new Error(stream+' exceeds 16 MiB')
      else proc[stream]=readFileSync(file,'utf8')
    }
  }finally{
    for(const fd of fds)closeSync(fd)
    rmSync(dir,{recursive:true,force:true})
  }
  let output=[proc.stdout,proc.stderr,proc.error?.message,proc.signal].filter(Boolean).join('\n')
  let ok=proc.status===0&&!proc.error
  let tests=[]
  if(format==='tap'||format==='json'){
    try{
      const rows=format==='tap'?readTap(proc.stdout):JSON.parse(proc.stdout).tests
      if(!Array.isArray(rows)||!rows.length||rows.some(t=>!t?.name||typeof t.name!=='string'||!['pass','fail','skip'].includes(t.status)))
        throw Error('Expected nonempty tests with name and status')
      tests=rows.map(({name,status})=>({name,status}))
      ok=ok&&tests.every(t=>t.status==='pass')
    }catch(error){ok=false;output+='\n'+error.message}
  }
  return {output,run:{command:id,ms:Date.now()-start,status:ok?'pass':'fail',tests}}
}
