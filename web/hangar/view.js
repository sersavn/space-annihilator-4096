import * as T from 'three'
import { OrbitControls } from 'orbit'
import { geometry, panels } from './model.js'

function stars() {
  const points = []
  for (let i = 0; i < 8500; i++) {
    const p = new T.Vector3().randomDirection().multiplyScalar(1300)
    points.push(p.x,p.y,p.z)
  }
  const field = new T.BufferGeometry()
  field.setAttribute('position', new T.Float32BufferAttribute(points,3))
  return new T.Points(field, new T.PointsMaterial({size:1.4,sizeAttenuation:false,color:0x859bb5}))
}

function stage(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias:true, alpha:true })
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(36,1,.05,2400)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enablePan = false
  const ship = new T.Mesh(new T.BufferGeometry(), panels())
  const key = new T.DirectionalLight(0xfff3dd,2.25)
  key.position.set(-4,6,-3)
  const rim = new T.DirectionalLight(0x77ceff,2.7)
  rim.position.set(2,2,5)
  ship.material.fog = false
  const grid = referenceGrid()
  scene.fog = new T.FogExp2(0x0a192a,.006)
  const sky = stars()
  sky.material.fog = false
  scene.add(new T.HemisphereLight(0xe2edff,0x607799,1.6),key,rim,ship,sky,grid)
  return { renderer, scene, camera, orbit, ship, grid }
}

function referenceGrid() {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 128
  const ctx = tile.getContext('2d')
  ctx.strokeStyle = '#77badb'
  ctx.lineWidth = 2
  ctx.strokeRect(0,0,128,128)
  const map = new T.CanvasTexture(tile)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(200,200)
  map.anisotropy = 4
  const grid = new T.Mesh(new T.PlaneGeometry(1000,1000),new T.MeshBasicMaterial({map,side:T.DoubleSide}))
  grid.rotation.x = -Math.PI/2
  grid.visible = false
  grid.material.transparent = true
  grid.material.opacity = .45
  return grid
}

function frameShip(camera,orbit,model) {
  const radius = Math.hypot(model.width,model.height,model.length)/2
  const distance = radius * 4.1 / Math.min(1,camera.aspect)
  orbit.minDistance = radius * .7
  orbit.maxDistance = distance * 3
  camera.position.set(1,.74,-.8).setLength(distance)
  orbit.update()
}

function follow(camera,ship,model) {
  const distance = Math.hypot(model.width,model.height,model.length)*2.35/Math.min(1,camera.aspect)
  const elevation = .35
  camera.position.set(0,elevation,1).setLength(distance).applyQuaternion(ship.quaternion)
  camera.quaternion.copy(ship.quaternion)
  camera.rotateX(-Math.atan(elevation))
}

// Keep the reference plane below the entire roll envelope at spawn.
function gridHeight({ data, centerOfMass }) {
  const radius = [0,1].map(i => Math.max(centerOfMass[i] - data.bounds[i]/2,
    data.bounds[i+3]/2 - centerOfMass[i]))
  return -Math.hypot(...radius) - 3
}

export function viewer(canvas) {
  const {renderer,scene,camera,orbit,ship,grid} = stage(canvas)
  let model, layer, floor, flying = false
  function draw() {
    if (model) renderer.render(scene,camera)
  }
  function reset() {
    if (!model) return
    if (flying) return
    frameShip(camera,orbit,model)
    draw()
  }
  orbit.addEventListener('change',draw)
  new ResizeObserver(() => {
    const {clientWidth:w,clientHeight:h} = canvas
    if (!w || !h) return
    renderer.setSize(w,h,false)
    camera.aspect = w/h
    camera.updateProjectionMatrix()
    reset()
  }).observe(canvas)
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
  function flight(active) {
    flying = grid.visible = active
    orbit.enabled = !active
    ship.quaternion.identity()
    grid.position.set(0,floor,0)
    reset()
  }
  function move([x,y,z],orientation) {
    grid.position.set(-(x%5),floor-y,-(z%5))
    ship.quaternion.fromArray(orientation)
    follow(camera,ship,model)
    draw()
    return new T.Euler().setFromQuaternion(ship.quaternion,'YXZ').z*180/Math.PI
  }
  return {select,reset,flight,move}
}
