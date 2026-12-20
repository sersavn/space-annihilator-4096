import {readFileSync,writeFileSync,readdirSync,renameSync,unlinkSync,statSync} from 'node:fs'
import {join} from 'node:path'

export const valid=/^[a-f0-9-]{36}$/
const limit=20

// Live packets never participate in archive retention, even for older clients.
export function sessions(dir){
  const archive=new Map(),live=new Map()
  const path=id=>join(dir,id+'.json')
  const files=readdirSync(dir).filter(f=>f.endsWith('.json')&&valid.test(f.slice(0,-5)))
    .map(f=>f.slice(0,-5)).sort((a,b)=>statSync(path(a)).mtimeMs-statSync(path(b)).mtimeMs)
  for(const id of files.slice(-limit))archive.set(id,JSON.parse(readFileSync(path(id))))
  let latest

  function commit(id,rows){
    writeFileSync(path(id)+'.tmp',JSON.stringify(rows))
    renameSync(path(id)+'.tmp',path(id))
    archive.set(id,rows)
    live.delete(id)
    if(archive.size>limit){
      const oldest=archive.keys().next().value
      unlinkSync(path(oldest))
      archive.delete(oldest)
    }
  }

  function accept(p){
    if(typeof p.id!=='string'||!valid.test(p.id)||!Number.isSafeInteger(p.seq)||
      !Number.isFinite(p.at)||typeof p.mode!=='string'||!Array.isArray(p.events)||
      !p.events.every(e=>typeof e.name==='string'&&Number.isFinite(e.at)))return false
    const recording=p.recording===true
    if(archive.has(p.id)||(!recording&&p.finish===true))return false
    const rows=live.get(p.id)??[]
    if(rows.length&&(rows.at(-1).seq>=p.seq||(rows[0].recording===true)!==recording))return false
    if(p.clips?.length){
      let kept=1
      for(let i=rows.length-1;i>=0;i--){
        if(rows[i].clips?.length && ++kept>24)delete rows[i].clips
      }
    }
    rows.push(p)
    if(rows.length>(recording?1800:120))rows.shift()
    live.delete(p.id)
    live.set(p.id,rows)
    if(recording&&p.finish===true)commit(p.id,rows)
    if(live.size>limit)live.delete(live.keys().next().value)
    latest=rows
    return true
  }

  function snapshot(id){
    const list=Array.from(archive,([id,rows])=>({id,start:rows[0].at,end:rows.at(-1).at})).reverse()
    const rows=id?(archive.get(id)??live.get(id)??[]):(latest??[]).slice(-120)
    return {list,rows}
  }
  return {accept,snapshot}
}
