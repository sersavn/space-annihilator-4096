import { convoy } from './convoy.js'
import { gpuTime, resourceCounters } from './gpu-time.js'
import { cabinModel } from './cabin.js'
import { frameShip, follow } from '../camera/camera.js'
import * as T from 'three'
import { stage } from './stage.js'
import { geometry } from './model.js'

// Keep the reference plane below the entire roll envelope at spawn.
function gridHeight({ data, centerOfMass }) {
  const radius = [0,1].map(i => Math.max(centerOfMass[i] - data.bounds[i]/2,
    data.bounds[i+3]/2 - centerOfMass[i]))
  return -Math.hypot(...radius) - 3
}

function drawScene(renderer,scene,camera,meter) {
  resourceCounters(renderer.getContext(),meter.count)
  const timer = gpuTime(renderer.getContext(),meter.add)
  return () => {
    timer?.begin(meter.token())
    const start = performance.now()
    renderer.render(scene,camera)
    meter.add('render',performance.now()-start)
    timer?.end()
    const {calls,triangles,points,lines} = renderer.info.render
    meter.draw({calls,triangles,points,lines,geometries:renderer.info.memory.geometries})
  }
}

export function viewer(canvas,meter) {
  const {renderer,scene,camera,orbit,ship,grid,sky} = stage(canvas)
  let fleet, model, layer, floor, flying = false
  const draw = meter ? drawScene(renderer,scene,camera,meter) : ()=>renderer.render(scene,camera)
  function reset() {
    if (!model || flying) return
    frameShip(camera,orbit,model)
    draw()
  }
  if(meter)orbit.addEventListener('change',draw)
  if(meter)observe(canvas,renderer,camera,reset)
  function select(next,top = Infinity) {
    const changed = next !== model
    if (!changed && layer === top) return
    layer = top
    model = next
    ship.geometry.dispose()
    ship.geometry = geometry(model,top)
    floor = gridHeight(model)
    if (changed) reset()
    else draw()
  }
  const cameras = flightCameras(scene,camera,ship)
  function flight(active,layout,formation) {
    fleet?.dispose()
    fleet=formation?convoy(scene,ship,model,formation):null
    sky.material.color.setHex(fleet?0x405470:0x859bb5)
    flying=active
    grid.visible=active && !fleet
    camera.far=fleet?30000:2400
    camera.updateProjectionMatrix()
    cameras.prepare(model,layout,renderer)
    orbit.enabled = !active
    ship.quaternion.identity()
    grid.position.set(0,floor,0)
    reset()
  }
  function move([x,y,z],orientation,interior,frames,hidden=false) {
    grid.visible=flying && !fleet && !hidden
    grid.position.set(-(x%5),floor-y,-(z%5))
    ship.quaternion.fromArray(orientation)
    cameras.update(model,interior)
    fleet?.update(camera,frames,x,y,z)
    draw()
    return new T.Euler().setFromQuaternion(ship.quaternion,'YXZ').z*180/Math.PI
  }
  const offscreen=(width,height)=>benchmarkTarget(renderer,camera,width,height)
  return {select,reset,flight,move,offscreen}
}

function flightCameras(scene,camera,ship) {
  let cabin
  function perspective(inside) {
    ship.visible = !inside
    if (cabin) cabin.root.visible = inside
    const fov = inside ? 76 : camera.far>2400 ? 54 : 36
    if (camera.fov === fov) return
    camera.fov = fov
    camera.near = inside ? .025 : .05
    camera.updateProjectionMatrix()
  }
  function prepare(model,layout,renderer) {
    cabin?.dispose()
    cabin = layout ? cabinModel(model,layout) : null
    perspective(false)
    if (!cabin) return
    scene.add(cabin.root)
    warmup(renderer,scene,camera,cabin.root,perspective)
  }
  function update(model,interior) {
    perspective(!!interior)
    if (interior) {
      cabin.show(ship.quaternion,interior)
      camera.position.fromArray(interior.eyes)
      camera.quaternion.fromArray(interior.eyes,3)
    } else follow(camera,ship.quaternion,model)
  }
  return {prepare,update}
}

// Use the same framebuffer and light variants as play. A one-pixel scissor
// avoids shading the entire interior, while submitting every static mesh.
function warmup(renderer,scene,camera,root,perspective) {
  const rect = renderer.getScissor(new T.Vector4())
  const enabled = renderer.getScissorTest()
  const culled = []
  root.traverse(obj=>{
    if(obj.frustumCulled) {culled.push(obj);obj.frustumCulled=false}
  })
  try {
    renderer.setScissor(0,0,1,1)
    renderer.setScissorTest(true)
    renderer.render(scene,camera)
    perspective(true)
    renderer.render(scene,camera)
  } finally {
    for (const obj of culled) obj.frustumCulled=true
    perspective(false)
    renderer.setScissor(rect)
    renderer.setScissorTest(enabled)
  }
}

// Only the isolated benchmark uses readback. It drains the GPU once per batch.
function benchmarkTarget(renderer,camera,width,height) {
  const gl=renderer.getContext()
  const target=new T.WebGLRenderTarget(width,height,{samples:Math.min(4,renderer.capabilities.maxSamples)})
  const pixel=new Uint8Array(4)
  const debug=gl.getExtension("WEBGL_debug_renderer_info")
  camera.aspect=width/height
  camera.updateProjectionMatrix()
  renderer.setRenderTarget(target)
  return {
    samples:target.samples,
    device:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
    drain(){
      renderer.readRenderTargetPixels(target,0,0,1,1,pixel)
      if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('Ошибка WebGL')
    },
    dispose(){
      renderer.setRenderTarget(null)
      target.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}

function observe(canvas,renderer,camera,reset){
  const stage=canvas.parentElement
  const observer=new ResizeObserver(() => {
    const {clientWidth:w,clientHeight:h} = canvas
    if (!w || !h) return
    renderer.setSize(w,h,false)
    // Extend the frustum behind telemetry while keeping the optical axis on the flight controls.
    camera.setViewOffset(stage.clientWidth,h,0,0,w,h)
    reset()
  })
  observer.observe(canvas)
  observer.observe(stage)
}
