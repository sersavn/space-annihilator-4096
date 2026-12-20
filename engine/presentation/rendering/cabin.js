import * as T from 'three'
import { geometry, panels } from './model.js'

// Panel at the base of the front window. Values are read from the flight snapshot.
function instrument(root,model) {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 160
  const ctx = canvas.getContext('2d')
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  const display = new T.Mesh(new T.PlaneGeometry(1.8,.375),new T.MeshBasicMaterial({map}))
  const [x,y,z] = model.data.start
  display.position.set(x/2,y/2+.8,z/2-.87)
  display.scale.setScalar(.5)
  display.rotation.x = -.35
  root.add(display)
  let previous
  return (speed,target,walking) => {
    display.visible = !walking
    const key = Math.round(speed*10)+'/'+Math.round(target*10)
    if (walking || previous === key) return
    previous = key
    const label = [speed,target].map(v => v.toFixed(1))
    ctx.fillStyle = '#071722'
    ctx.fillRect(0,0,768,160)
    for (const [i,title] of ['СКОРОСТЬ   М/С','ЗАДАНО   М/С'].entries()) {
      const x = 24 + i*390
      ctx.fillStyle = i ? '#ffc078' : '#83ffeb'
      ctx.fillRect(x,12,320,4)
      ctx.font = 'bold 24px system-ui'
      ctx.fillText(title,x,51)
      ctx.font = 'bold 74px monospace'
      ctx.fillText(label[i],x,132,320)
    }
    map.needsUpdate = true
  }
}

// Finch trim is in blueprint metres, with the same mass origin as the hull.
function fittings(root) {
  function block(x,y,z,w,h,d,color,lit=false) {
    const material = lit ? new T.MeshBasicMaterial({color}) : new T.MeshStandardMaterial({color})
    const part = new T.Mesh(new T.BoxGeometry(w,h,d),material)
    part.position.set(x,y,z)
    root.add(part)
  }
  for (const x of [4.04,5.96]) {
    block(x,1.25,2.02,.085,1.55,.1,0x192b3e)
    block(x,1.25,2.074,.016,1.3,.006,0x68e7ff,true)
  }
  for (const x of [4.15,5.85]) {
    block(x,2.44,3.75,.1,.045,1.95,0xc0fbff,true)
    block(x,.006,4.25,.04,.01,1.45,0xf0a458,true)
    block(x,.006,6.15,.04,.01,1.25,0xf0a458,true)
  }
  for (const z of [2.025,4.98,5.52]) {
    block(5,1.95,z,1.95,.08,.06,0x172536)
    block(5,1.95,z,.86,.033,.065,0x85ffff,true)
  }
  const pad = new T.Mesh(new T.RingGeometry(.3,.34,48),new T.MeshBasicMaterial({color:0x65ebd6}))
  pad.rotation.x = -Math.PI/2
  pad.position.set(5.25,.009,3.75)
  root.add(pad)
  for (const z of [3.8,6.5]) {
    const lamp = new T.PointLight(z < 5 ? 0xbceaff : 0xffd19e,3,5)
    lamp.position.set(5,2.05,z)
    root.add(lamp)
  }
}

export function cabinModel(model,layout) {
  const root = new T.Group()
  function mesh(parts,material) {
    const data = {...model.data,parts}
    const item = new T.Mesh(geometry({...model,data},Infinity),material)
    root.add(item)
    return item
  }
  const wall = panels()
  wall.color.set(0x91a4b3)
  mesh(layout.hull,wall)
  mesh(layout.glass,new T.MeshBasicMaterial({color:0x72d6ff,transparent:true,opacity:.08,depthWrite:false}))

  const trim = new T.Group()
  trim.position.fromArray(model.centerOfMass).negate()
  root.add(trim)
  const lamp = new T.PointLight(0xdaf6ff,2.8,5)
  root.add(lamp)
  if (model.name==='Finch') fittings(trim)
  else deckMarkers(trim,model.data)
  machinery(trim,model.data)
  const update = instrument(trim,model)
  const chair = captainSeat(trim,model.data.start)
  update(0,0,false)
  const gateMaterial = panels()
  const gates = layout.doors.map((parts,i)=>[mesh(parts,gateMaterial),bulkhead(trim,model,i)])
  return {
    root,
    show(orientation,{open,speed,target,walking,eyes,hidden}) {
      root.quaternion.copy(orientation)
      lamp.position.fromArray(eyes).applyQuaternion(orientation.clone().invert())
      gates.forEach(([gate,sign],i)=>{gate.visible = sign.visible = !(open & (1<<i))})
      chair.scale.y = walking ? .09 : 1
      update(speed,target,walking || hidden)
    },
    dispose() {
      root.removeFromParent()
      const resources = new Set()
      root.traverse(item => {
        if (item.isInstancedMesh) item.dispose()
        resources.add(item.geometry).add(item.material?.map).add(item.material)
      })
      for(const resource of resources) resource?.dispose()
    }
  }
}

function captainSeat(root,start) {
  const chair = new T.Group()
  chair.position.set(start[0]/2,start[1]/2,start[2]/2)
  root.add(chair)
  const cushion = (w,h,d,x,y,z,color) => {
    const item = new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color}))
    item.position.set(x,y,z)
    chair.add(item)
  }
  cushion(.33,.36,.33,0,.18,0,0x46546a)
  cushion(.51,.12,.49,0,.42,0,0x172635)
  cushion(.48,.62,.09,0,.77,.21,0x23344a)
  cushion(.32,.15,.11,0,1.15,.21,0xdf8a3e)
  for (const x of [-.26,.26]) cushion(.07,.13,.38,x,.59,0,0x263343)
  return chair
}

function plate(group,x,y,z,width,height,reverse,paint) {
  const canvas = document.createElement('canvas')
  canvas.width = 384
  canvas.height = Math.round(canvas.width * height / width)
  const ctx = canvas.getContext('2d')
  ctx.scale(.5,.5)
  paint(ctx,canvas.height*2)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const sign = new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshBasicMaterial({map}))
  sign.position.set(x,y,z)
  if (reverse) sign.rotation.y = Math.PI
  group.add(sign)
}

function deckMarkers(root,data) {
  const [x,y,z] = data.start
  const ring = new T.Mesh(new T.RingGeometry(.31,.35,40),new T.MeshBasicMaterial({color:0x72ffde}))
  ring.position.set(x/2,y/2+.01,z/2)
  ring.rotation.x = -Math.PI/2
  root.add(ring)
  for (const lift of data.lifts) {
    for (const stop of [lift.top,lift.bottom]) {
      const pad = new T.Mesh(new T.BoxGeometry(1.49,.04,1.49),new T.MeshStandardMaterial({color:0x235b6d}))
      pad.position.set(lift.x/2,stop/2-.015,lift.z/2)
      root.add(pad)
      const mark = ring.clone()
      mark.position.copy(pad.position)
      mark.position.y+=.03
      root.add(mark)
    }
  }
}

function bulkhead(root,model,index) {
  const points=model.data.doors[index]
  const signs = new T.Group()
  const bounds = new T.Box3().setFromPoints(points.map(p=>new T.Vector3(...p)))
  bounds.getCenter(signs.position).addScalar(.5).multiplyScalar(.5)
  const {x,y,z}=bounds.getSize(new T.Vector3()).addScalar(1).multiplyScalar(.5)
  if(z>x) signs.rotation.y=Math.PI/2
  signs.scale.set(Math.max(x,z)/2,y/2,Math.min(x,z)*2)
  root.add(signs)
  for (const side of [true,false]) {
    if (!side && model.name!=='Finch') {
      const back = signs.children[0].clone()
      back.rotation.y = 0
      back.position.z = .255
      signs.add(back)
      continue
    }
    plate(signs,0,0,side ? -.255 : .255,1.98,1.98,side,(ctx,h) => {
      ctx.fillStyle = '#172837'
      ctx.fillRect(0,0,768,h)
      for (const x of [14,392]) {
        ctx.fillStyle = '#405668'
        ctx.fillRect(x,16,362,736)
        ctx.fillStyle = '#283c4e'
        ctx.fillRect(x+16,52,330,664)
        ctx.fillStyle = '#ffa955'
        for (let y=78; y<695; y+=44) ctx.fillRect(x===14?x+20:x+326,y,14,24)
      }
      ctx.fillStyle = '#071623'
      ctx.fillRect(138,110,492,155)
      ctx.fillStyle = '#f7ac55'
      ctx.font = 'bold 22px monospace'
      ctx.textAlign = 'center'
      ctx.fillText(model.name.toUpperCase()+'    /    '+String(index+1).padStart(2,'0'),384,150)
      ctx.fillStyle = '#e4f3ff'
      ctx.font = 'bold 36px system-ui'
      ctx.fillText(model.name==='Finch' ? (side ? 'МАШИННЫЙ ОТСЕК' : 'МОСТИК') : 'ПЕРЕБОРКА',384,207)
      ctx.fillStyle = '#74ead6'
      ctx.fillRect(210,239,348,5)
      ctx.font = 'bold 88px monospace'
      ctx.fillText('‹   ›',384,413)
    })
  }
  return signs
}

function machinery(root,{modules,parts,lights}) {
  const lamps = new T.InstancedMesh(new T.BoxGeometry(.42,.03,.13),
    new T.MeshBasicMaterial({color:0xc5faff}),lights.length)
  lights.forEach(([x,y,z],i)=>lamps.setMatrixAt(i,new T.Matrix4().makeTranslation(x/2,y/2-.02,z/2)))
  root.add(lamps)
  const engines = new Map()
  for (let i=0;i<parts.length;i+=5) {
    const id = parts[i+4]
    if (modules[id]?.name!=='Engine') continue
    if (!engines.has(id)) engines.set(id,new T.Box3())
    engines.get(id).expandByPoint(new T.Vector3().fromArray(parts,i))
  }
  let n=1
  for (const box of engines.values()) {
    const {x,y} = box.getCenter(new T.Vector3())
    const size = box.getSize(new T.Vector3()).addScalar(1).multiplyScalar(.5)
    equipment(root,(x+.5)/2,(y+.5)/2,box.min.z/2-.004,size,n++)
  }
}

function equipment(root,x,y,z,size,index) {
  const w = Math.min(1.97,size.x-.03,(size.y-.03)*1.34)
  plate(root,x,y,z,w,w*.745,true,(ctx,h) => {
    ctx.fillStyle = '#232f3a'
    ctx.fillRect(0,0,768,h)
    ctx.fillStyle = '#ffb665'
    ctx.font = 'bold 36px monospace'
    ctx.fillText(String(index).padStart(2,'0')+'   /   ДВИГАТЕЛЬ',36,64)
    for (const x of [32,212,392,572]) {
      ctx.fillStyle = '#485465'
      ctx.fillRect(x,105,162,430)
      ctx.fillStyle = '#101e28'
      for (let y=126;y<476;y+=26) ctx.fillRect(x+14,y,134,17)
      ctx.fillStyle = '#ffae50'
      ctx.fillRect(x+14,502,134,9)
    }
  })
}
