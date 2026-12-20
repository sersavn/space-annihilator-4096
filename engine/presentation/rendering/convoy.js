import * as T from 'three'
import { geometry, palette } from './model.js'
import { localCell } from '../../../game/ships/catalog.mjs'

// Sample the outermost voxel layer of each face. Internal modules stay hidden.
function block(){
  const box=new T.Box3()
  const faces=Array.from({length:6},()=>({depth:-Infinity,color:new T.Color(),n:0}))
  function include(point,color){
    box.expandByPoint(point)
    for(let i=0;i<6;i++){
      const face=faces[i]
      const depth=point.getComponent(i>>1)*(i%2?-1:1)
      if(depth<face.depth)continue
      if(depth>face.depth){
        face.depth=depth
        face.color.setRGB(0,0,0)
        face.n=0
      }
      face.color.add(color)
      face.n++
    }
  }
  return {box,faces,include}
}

// Collapse occupied cells into aligned blocks. Keep the original mass origin at every LOD.
function proxy(model, columns, rows) {
  const {parts:p,bounds:b}=model.data
  const bins=new Map(), v=new T.Vector3(), color=palette(model.data)
  for(let i=0;i<p.length;i+=5){
    const key=Math.floor((p[i]-b[0])*columns/(b[3]-b[0]))+
      columns*Math.floor((p[i+2]-b[2])*rows/(b[5]-b[2]))
    if(!bins.has(key)) bins.set(key,block())
    bins.get(key).include(v.fromArray(localCell(model,i)),color(p[i+3],p[i+4]))
  }
  const cube=new T.BoxGeometry(), points=[], colors=[]
  for(const {box,faces} of bins.values()){
    for(const face of faces)face.color.multiplyScalar(1/face.n)
    box.expandByScalar(.25)
    const size=box.getSize(new T.Vector3()), centre=box.getCenter(new T.Vector3())
    for(const index of cube.index.array){
      v.fromBufferAttribute(cube.attributes.position,index).multiply(size).add(centre)
      points.push(v.x,v.y,v.z)
      faces[index>>2].color.toArray(colors,colors.length)
    }
  }
  cube.dispose()
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.computeVertexNormals()
  return g
}

export function convoy(scene,ship,model,{models,types,lod}) {
  const count=types.length
  const counts=new Uint32Array(models.length)
  for(const type of types)counts[type]++
  const groups=models.map((m,i)=>counts[i]?batches(scene,ship,m,counts[i],m===model):null)
  const levels=groups.flatMap(g=>g?.levels??[])
  const rotation=new T.Quaternion()
  const dust=drift(scene)
  const tint=new T.Color()
  const matrix=new T.Matrix4(), frustum=new T.Frustum()
  const sphere=new T.Sphere()
  function update(camera,frames,x,y,z){
    dust.update(x,y,z)
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for(const mesh of levels) mesh.count=0
    const [near,medium,far]=lod.metres
    for(let i=0;i<count;i++){
      const group=groups[types[i]]
      sphere.radius=group.radius
      const p=sphere.center.fromArray(frames,i*7)
      if(!frustum.intersectsSphere(sphere))continue
      const d=p.distanceToSquared(camera.position)
      const mesh=group.levels[d<near**2?0:d<medium**2?1:d<far**2?2:3]
      if(mesh.instanceColor)mesh.setColorAt(mesh.count,tint.setScalar(1/(1+d/350000)))
      mesh.setMatrixAt(mesh.count++,matrix.makeRotationFromQuaternion(rotation.fromArray(frames,i*7+3)).setPosition(p))
    }
    uploadLevels(levels)
  }
  function dispose(){
    dust.dispose()
    scene.remove(...levels)
    for(const group of groups)group?.dispose()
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
  const material=new T.MeshLambertMaterial({vertexColors:true,fog:false})
  const levels=[shared?ship.geometry:geometry(model,Infinity),proxy(model,7,12),proxy(model,3,3),proxy(model,1,3)].map((g,i)=>{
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
