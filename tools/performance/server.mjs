import {createServer} from 'node:http'
import {readFileSync,writeFileSync,mkdirSync,renameSync,unlinkSync} from 'node:fs'
import {sessions,valid} from './sessions.mjs'
const dir='reports/performance/'
mkdirSync(dir,{recursive:true})
const files={'/':'index.html','/app.js':'app.js','/recorder.js':'recorder.js','/style.css':'style.css'}
const origins=['http://127.0.0.1:8000','http://localhost:8000']
const store=sessions(dir)
const slot=dir+'flight.json'
let flight=null,owner
try{flight=JSON.parse(readFileSync(slot))}catch(error){if(error.code!=='ENOENT')throw error}
function manual({id,start,clip}){
  if(typeof id!=='string'||!valid.test(id))return false
  if(start){
    try{unlinkSync(slot)}catch(error){if(error.code!=='ENOENT')throw error}
    owner=id
    flight=null
    return true
  }
  if(id!==owner)return false
  if(clip){
    if(!clip.manual||!Array.isArray(clip.samples)||!clip.samples.some(f=>f[0]===0))return false
    writeFileSync(slot+'.tmp',JSON.stringify(clip))
    renameSync(slot+'.tmp',slot)
    flight=clip
  }
  owner=undefined
  return true
}

function snapshot(id){
  let runs=[]
  try{runs=JSON.parse(readFileSync('reports/quality/performance.json')).runs}catch{}
  return {flight,...store.snapshot(id),runs}
}
createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  if(req.headers.host!=='127.0.0.1:4187')return res.writeHead(403).end()
  try{
    if(req.method==='POST' && ['/sample','/flight'].includes(req.url) && origins.includes(req.headers.origin)){
      res.setHeader('Access-Control-Allow-Origin',req.headers.origin)
      let body=''
      for await(const chunk of req){
        body+=chunk
        if(body.length>262144)return res.writeHead(413).end()
      }
      const accept=req.url==='/flight'?manual:store.accept
      return res.writeHead(accept(JSON.parse(body))?204:400).end()
    }
    if(req.method!=='GET')return res.writeHead(403).end()
    const url=new URL(req.url,'http://127.0.0.1')
    if(url.pathname==='/data'){
      res.setHeader('Content-Type','application/json')
      return res.end(JSON.stringify(snapshot(url.searchParams.get('id'))))
    }
    if(!Object.hasOwn(files,url.pathname))return res.writeHead(404).end()
    const file=files[url.pathname]
    res.setHeader('Content-Type',({'js':'text/javascript','css':'text/css','html':'text/html'})[file.split('.')[1]]+'; charset=utf-8')
    res.end(readFileSync(new URL(file,import.meta.url)))
  }catch{res.writeHead(400).end()}
}).listen(4187,'127.0.0.1',()=>console.log('Performance Dashboard http://127.0.0.1:4187/'))
