import * as T from 'three'
import { geometry } from './model.js'
import { localCell } from '../../../game/ships/catalog.mjs'

// Collapse occupied cells into aligned blocks. Keep the original mass origin at every LOD.
function proxy(model, columns, rows) {
  const {parts:p,bounds:b}=model.data
  const bins=new Map(), v=new T.Vector3()
  for(let i=0;i<p.length;i+=5){
    const key=Math.floor((p[i]-b[0])*columns/(b[3]-b[0]))+
      columns*Math.floor((p[i+2]-b[2])*rows/(b[5]-b[2]))
    if(!bins.has(key)) bins.set(key,new T.Box3())
    bins.get(key).expandByPoint(v.fromArray(localCell(model,i)))
  }
  const cube=new T.BoxGeometry(), points=[]
  for(const box of bins.values()){
    box.expandByScalar(.25)
    const size=box.getSize(new T.Vector3()), centre=box.getCenter(new T.Vector3())
    for(const index of cube.index.array){
      v.fromBufferAttribute(cube.attributes.position,index).multiply(size).add(centre)
      points.push(v.x,v.y,v.z)
    }
  }
  cube.dispose()
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.computeVertexNormals()
  return g
}

export function convoy(scene,ship,model,{models,types}) {
  const count=types.length
  const counts=new Uint32Array(models.length)
  for(const type of types)counts[type]++
  const groups=models.map((m,i)=>counts[i]?batches(scene,ship,m,counts[i],m===model):null)
  const levels=groups.flatMap(g=>g?.levels??[])
  const rotation=new T.Quaternion()
  const dust=drift(scene)
  const tint=new T.Color()
  const distant=new T.BufferGeometry()
  const positions=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage)
  distant.setAttribute('position',positions)
  const dots=new T.Points(distant,new T.PointsMaterial({size:2.4,sizeAttenuation:false,color:0x8de7ff,fog:false}))
  dots.frustumCulled=false
  distant.setDrawRange(0,0)
  scene.add(dots)
  const matrix=new T.Matrix4(), frustum=new T.Frustum()
  const sphere=new T.Sphere()
  function update(camera,frames,x,y,z){
    dust.update(x,y,z)
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for(const mesh of levels) mesh.count=0
    let n=0
    for(let i=0;i<count;i++){
      const group=groups[types[i]]
      sphere.radius=group.radius
      const p=sphere.center.fromArray(frames,i*7)
      if(!frustum.intersectsSphere(sphere))continue
      const d=p.distanceToSquared(camera.position)
      if(d>2000**2){positions.setXYZ(n++,p.x,p.y,p.z);continue}
      const mesh=group.levels[d<100**2?0:d<500**2?1:2]
      if(mesh.instanceColor)mesh.setColorAt(mesh.count,tint.setScalar(1/(1+d/350000)))
      mesh.setMatrixAt(mesh.count++,matrix.makeRotationFromQuaternion(rotation.fromArray(frames,i*7+3)).setPosition(p))
    }
    uploadLevels(levels)
    dots.visible=n>0
    distant.setDrawRange(0,n)
    if(n)upload(positions,n*3)
  }
  function dispose(){
    dust.dispose()
    scene.remove(...levels,dots)
    for(const group of groups)group?.dispose()
    dots.material.dispose()
    distant.dispose()
  }
  return {update,dispose}
}

function uploadLevels(levels){
    for(const mesh of levels){
      mesh.visible=mesh.count>0
      if(mesh.visible && mesh.instanceColor)upload(mesh.instanceColor,mesh.count*3)
      if(mesh.visible)upload(mesh.instanceMatrix,mesh.count*16)
    }
}

function upload(attribute,length){
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(0,length)
  attribute.needsUpdate=true
}

function batches(scene,ship,model,count,shared){
  const material=new T.MeshLambertMaterial({color:model.data.appearance?.wall??0xb7cede,fog:false})
  const levels=[shared?ship.geometry:geometry(model,Infinity),proxy(model,7,12),proxy(model,3,3)].map((g,i)=>{
    const mesh=new T.InstancedMesh(g,i?material:ship.material,count)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled=false
    mesh.count=0
    if(i)mesh.setColorAt(0,new T.Color())
    scene.add(mesh)
    return mesh
  })
  function dispose(){
    for(const mesh of levels)mesh.dispose()
    for(const mesh of levels.slice(shared?1:0))mesh.geometry.dispose()
    material.dispose()
  }
  return {levels,dispose,radius:Math.hypot(model.length,model.width,model.height)}
}

// A sparse, world-locked field gives parallax even when the fleet matches the pilot's velocity.
function drift(scene){
  const points=new Float32Array(3*950), seeds=points.map(()=>Math.random()*500)
  const g=new T.BufferGeometry()
  const attr=new T.BufferAttribute(points,3)
  g.setAttribute('position',attr)
  const material=new T.PointsMaterial({size:1.5,sizeAttenuation:false,color:0x9dc8d6,fog:false})
  const dust=new T.Points(g,material)
  dust.frustumCulled=false
  scene.add(dust)
  function update(x,y,z){
    for(let i=0;i<points.length;i+=3){
      points[i]=periodic(seeds[i]-x)
      points[i+1]=periodic(seeds[i+1]-y)
      points[i+2]=periodic(seeds[i+2]-z)
    }
    attr.needsUpdate=true
  }
  return {update,dispose(){scene.remove(dust);g.dispose();material.dispose()}}
}
function periodic(v){return v-500*Math.round(v/500)}
