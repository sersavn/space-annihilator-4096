import * as T from 'three'
import { panels } from './model.js'
import { hangarLights } from '../lighting/hangar.js'
import { OrbitControls } from 'orbit'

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

function createRenderer(canvas) {
  let reason
  const report = event => { reason = event.statusMessage }
  canvas.addEventListener('webglcontextcreationerror',report)
  try {
    for (const antialias of [true,false]) {
      const context = canvas.getContext('webgl2',{alpha:true,antialias})
      if (context && !context.isContextLost()) {
        return new T.WebGLRenderer({canvas,context,antialias,alpha:true})
      }
    }
  } finally {
    canvas.removeEventListener('webglcontextcreationerror',report)
  }
  if (reason) console.warn('WebGL 2',reason)
  throw new Error('WebGL 2 недоступен. Откройте игру в браузере с работающим графическим ускорением.')
}

export function stage(canvas) {
  const renderer = createRenderer(canvas)
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(36,1,.05,2400)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enablePan = false
  const ship = new T.Mesh(new T.BufferGeometry(), panels())
  ship.material.fog = false
  const grid = referenceGrid()
  scene.fog = new T.FogExp2(0x0a192a,.006)
  const sky = stars()
  sky.material.fog = false
  scene.add(...hangarLights(),ship,sky,grid)
  return { renderer, scene, camera, orbit, ship, grid, sky }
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
