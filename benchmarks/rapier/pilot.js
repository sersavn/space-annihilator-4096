import * as T from 'three'
import {convoy} from '../engine/presentation/rendering/convoy.js'
import {steering} from '../engine/platform/input/steering.js'
import {profile} from '../game/ships/catalog.mjs'
import {files,catalog} from './catalog.mjs'

const el=id=>document.getElementById(id)
const params=new URLSearchParams(location.search)
const n=Number(params.get('count'))
const count=[16,64,256,1024,4096].includes(n)?n:4096
const index=Number(params.get('ship')??1)
const selected=files[index]?index:1
const mixed=params.get('mixed')!=='0'
const canvas=document.querySelector('canvas')
const scene=new T.Scene(),camera=new T.PerspectiveCamera(62,1,.1,14000)
const renderer=new T.WebGLRenderer({canvas,antialias:true})
renderer.setClearColor(0x060c16)
const key=new T.DirectionalLight(0xfff5dc,2.2)
key.position.set(1,2,1)
scene.add(key,new T.HemisphereLight(0xe4f3ff,0x637da1,1.7))
function resize(){
  renderer.setSize(innerWidth,innerHeight,false)
  camera.aspect=innerWidth/innerHeight
  camera.updateProjectionMatrix()
}
resize()
addEventListener('resize',resize)
const read=async path=>(await fetch('../'+path)).json()
const data=await Promise.all((mixed?files:[files[selected]]).map(f=>read('assets/ships/'+f+'.json')))
const spec=await read('game/ships/properties.json')
const models=data.map(d=>profile(d,spec))
const me=models[mixed?selected:0]
const setup={json:catalog(data,spec),count,selected:mixed?selected:0,
  seed:Number(params.get('seed')??4096)>>>0,shape:'voxel'}
el('ship').textContent=me.name+' · '+count+' кораблей · Rapier 3D'
const material=new T.MeshLambertMaterial({vertexColors:true})
const worker=new Worker('./pilot-worker.js',{type:'module'})
const keys=new Set()
let running=false,sideView=false,view,frames,stats,busy=true,elapsed=0,last=0,dx=0,dy=0
const steer=steering(canvas,el('hint'),(x,y)=>{dx+=x;dy+=y})
function play(value){
  if(!view||!stats)return
  running=value
  el('play').textContent=running?'Пауза':'Продолжить'
  keys.clear();dx=dy=elapsed=0
  steer(running)
  if(!running)document.body.classList.remove('hide-ui')
  hud()
}
function hud(){
  const [speed,range,closing,impact,ticks]=stats
  const outcome=impact>0?'Удар · '+Math.round(impact/1000)+' кН·с':closing<0?'Удаление':'Сближение'
  el('event').textContent=!ticks&&!running?'Встречный курс · уклонись или иди на таран':(running?'':'Пауза · ')+outcome
  el('stats').textContent=speed.toFixed(1)+' м/с   ·   '+range.toFixed(1)+' м   ·   '+closing.toFixed(1)+' м/с сближения   ·   '+(ticks/60).toFixed(1)+' с'
}
const relative=new Float32Array(count*7),q=new T.Quaternion(),point=new T.Vector3()
function draw(){
  relative.set(frames)
  for(let i=0;i<relative.length;i+=7)for(let axis=0;axis<3;axis++)relative[i+axis]-=frames[axis]
  q.fromArray(frames,3)
  const dist=me.length*2.1
  camera.position.set(...(sideView?[dist*1.5,dist*.55,dist*.2]:[0,me.height*1.42,dist])).applyQuaternion(q)
  camera.up.set(0,1,0).applyQuaternion(q)
  camera.lookAt(point.set(0,sideView?0:me.height*.85,0).applyQuaternion(q))
  view.update(camera,relative,frames[0],frames[1],frames[2])
  point.fromArray(relative,7).project(camera)
  const marker=el('target')
  marker.hidden=Math.abs(point.z)>1||Math.abs(point.x)>1||Math.abs(point.y)>1||stats[1]<me.length
  marker.style.left=(point.x+1)*50+'%'
  marker.style.top='calc('+(1-point.y)*50+'% - 13px)'
  renderer.render(scene,camera)
  hud()
}
function error(message){running=false;steer(false);el('play').disabled=true;el('event').textContent=message}
worker.onerror=e=>error(e.message)
worker.onmessage=({data:d})=>{
  if(d.error)return error(d.error)
  if(d.types){
    view=convoy(scene,{material},null,{models,types:d.types,lod:{metres:[140,450,1600]}})
    el('target').textContent=models[d.types[1]].name
    return
  }
  frames=d.frames;stats=d.stats;busy=false
  el('play').disabled=false
  draw()
}
worker.postMessage(setup)
function angle(amount){return Math.max(-1.8,Math.min(1.8,amount))}
const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b))
function loop(now){
  requestAnimationFrame(loop)
  if(running)elapsed=Math.min(4,elapsed+(now-last)*.06)
  last=now
  if(!running||busy||elapsed<1)return
  const steps=Math.floor(elapsed)
  elapsed-=steps
  const input=[axis('KeyW','KeyS'),axis('KeyD','KeyA'),
    angle(axis('ArrowRight','ArrowLeft')+dx*.18/steps),
    angle(axis('ArrowUp','ArrowDown')-dy*.18/steps),axis('KeyQ','KeyE')*Math.PI/2]
  dx=dy=0
  busy=true
  worker.postMessage({steps,input,frames},[frames.buffer])
}
requestAnimationFrame(loop)
const toggle=()=>play(!running)
el('play').onclick=toggle
el('reset').onclick=()=>location.reload()
el('camera').onclick=()=>{sideView=!sideView;if(!busy)draw()}
addEventListener('resize',()=>{if(!busy)draw()})
addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey)return
  if(e.code==='Space'||e.code.startsWith('Arrow'))e.preventDefault()
  if(e.repeat)return
  if(e.code==='Space')toggle()
  else if(e.code==='KeyR')el('reset').click()
  else if(e.code==='KeyV')el('camera').click()
  else if(e.code==='KeyH'&&running)document.body.classList.toggle('hide-ui')
  else if(running)keys.add(e.code)
})
addEventListener('keyup',e=>keys.delete(e.code))
addEventListener('blur',()=>{if(running)play(false)})
