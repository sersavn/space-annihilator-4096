import * as T from 'three'
import {OrbitControls} from 'orbit'
import {convoy} from '../engine/presentation/rendering/convoy.js'
import {profile} from '../game/ships/catalog.mjs'
import {files,catalog} from './catalog.mjs'

const el=id=>document.getElementById(id)
const material=new T.MeshLambertMaterial({vertexColors:true})
const scene=new T.Scene(),camera=new T.PerspectiveCamera(52,1,0.35,20000)
const renderer=new T.WebGLRenderer({canvas:document.querySelector('canvas'),antialias:true})
const controls=new OrbitControls(camera,renderer.domElement)
renderer.setClearColor(0x060c16)
scene.add(new T.HemisphereLight(0xe4f3ff,0x637da1,1.7))
const key=new T.DirectionalLight(0xfff5dc,2.2)
key.position.set(1,2,1)
scene.add(key)
function resize(){
  renderer.setSize(innerWidth,innerHeight,false)
  camera.aspect=innerWidth/innerHeight
  camera.updateProjectionMatrix()
}
resize()
addEventListener('resize',resize)
const read=async path=>(await fetch('../'+path)).json()
const data=await Promise.all(files.map(f=>read('assets/ships/'+f+'.json')))
const spec=await read('game/ships/properties.json')
const models=data.map(d=>profile(d,spec))
const json=catalog(data,spec)
// Pixel-sized tactical marks stay visible where hulls project to subpixel sizes.
const dots=new T.BufferGeometry()
const points=new T.BufferAttribute(new Float32Array(4096*3),3)
const tint=new T.BufferAttribute(new Float32Array(4096*3),3)
dots.setAttribute('position',points)
dots.setAttribute('color',tint)
const overview=new T.Points(dots,new T.PointsMaterial({size:3,sizeAttenuation:false,vertexColors:true,depthTest:false}))
overview.frustumCulled=false
overview.renderOrder=1
scene.add(overview)
let dirty=true
controls.addEventListener('change',()=>dirty=true)
addEventListener('resize',()=>dirty=true)
let view,worker,types,frames=[],times=[],batch,pair,at=0,playing=false,last=0,wide=false,done=false
function play(state){
  playing=state
  el('play').textContent=playing?'Пауза':'Пуск'
}
function focus(all){
  wide=all
  dirty=true
  overview.visible=all
  for(const obj of scene.children)if(obj.isPoints&&obj!==overview)obj.visible=!all
  const a=models[types[pair*2]],b=models[types[pair*2+1]]
  const distance=Math.max(a.length,b.length,28)*1.45
  camera.position.copy(all?new T.Vector3(900,800,batch?Math.max(7500,11400/camera.aspect):4400):new T.Vector3(distance,distance*.46,distance*.16))
  controls.target.set(0,0,0)
  controls.update()
}
function result(r){
  const sorted=times.slice(10).sort((a,b)=>a-b)
  const ms=f=>sorted[Math.min(sorted.length-1,Math.floor(f*sorted.length))].toFixed(2)
  const late=sorted.filter(v=>v>1000/60).length
  el('result').textContent='Импульс получили '+r.impulse_pairs+' пар · Физика, мс за тик · медиана '+ms(.5)+' · P95 '+ms(.95)+' · макс. '+ms(1)+' · свыше 16,67 мс '+late+' / '+sorted.length
}
function run(){
  worker?.terminate()
  view?.dispose()
  view=null
  frames=[];times=[];at=0;pair=0;done=false
  play(false)
  batch=Number(el('batch').value)
  for(let i=0;i<4096;i++){
    if(batch && i%2)tint.setXYZ(i,1,.34,.06)
    else tint.setXYZ(i,.10,.83,1)
  }
  tint.needsUpdate=true
  el('time').max=0
  el('result').textContent='Подготовка 4096 кораблей…'
  worker=new Worker('./worker.js',{type:'module'})
  worker.onerror=e=>el('result').textContent=e.message
  worker.onmessage=({data:d})=>{
    if(d.error){el('result').textContent=d.error;return}
    if(d.types){
      types=d.types
      view=convoy(scene,{material},null,{models,types,lod:{metres:[120,450,1600]}})
      focus(!batch)
    }
    if(d.frames){
      frames.push(d.frames)
      if(frames.length>1)times.push(d.ms)
      if(!playing)at=Math.min(30,frames.length-1)
      el('time').max=frames.length-1
      el('result').textContent='Расчёт · тик '+(frames.length-1)+' · '+d.ms.toFixed(2)+' мс'
    }
    if(d.report){
      result(d.report)
      done=true;at=batch?20:0
      play(true)
      worker.terminate()
    }
  }
  worker.postMessage({json,batch,shape:el('shape').value,ccd:el('ccd').checked})
}
el('run').onclick=run
el('play').onclick=()=>play(!playing)
el('time').oninput=e=>{play(false);at=Number(e.target.value)}
el('wide').onclick=()=>{if(view)focus(true)}
el('pair').onclick=()=>{
  if(!view)return
  pair=wide?pair:(pair+1)%2048
  if(batch)at=Math.min(28+Math.floor(pair/batch),frames.length-1)
  focus(false)
}
const positions=new Float32Array(4096*7)
function animate(now){
  requestAnimationFrame(animate)
  const dt=Math.min(.08,(now-last)/1000)
  last=now
  if(!frames.length)return
  if(playing){
    at+=dt*60*Number(el('speed').value)
    if(at>=frames.length)at=done?(batch&&!wide?Math.max(0,Math.floor(pair/batch)+16):0):frames.length-1
  }
  const i=Math.floor(at)
  if(!dirty && el('time').valueAsNumber===i)return
  dirty=false
  const src=frames[i]
  el('time').value=i
  const names=models[types[2*pair]].name+' / '+models[types[2*pair+1]].name
  el('tick').textContent=(wide?'4096':names)+' · '+i
  positions.set(src)
  if(!wide)for(let k=0;k<3;k++){
    const centre=(src[14*pair+k]+src[14*pair+7+k])/2
    for(let j=k;j<src.length;j+=7)positions[j]-=centre
  }
  if(wide){
    for(let j=0;j<4096;j++)points.setXYZ(j,src[7*j],src[7*j+1],src[7*j+2])
    points.needsUpdate=true
  }
  view.update(camera,positions,0,0,0)
  renderer.render(scene,camera)
}
run()
requestAnimationFrame(animate)
