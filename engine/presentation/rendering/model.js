import * as T from 'three'
import { surface, localCell } from '../../../game/ships/catalog.mjs'

const cube = new T.BoxGeometry(.5, .5, .5)
const { position, normal, uv } = cube.attributes

export function palette({ modules, appearance: a }) {
  const hull = [a?.wall ?? '#c3d1de', '#677a93', '#36485e', '#29bcdf']
  const colors = [...hull, ...modules.map(m => m.color ?? '#e3a54a')].map(c => new T.Color(c))
  return (material, module) => colors[module < 0 ? material : module + 4] ?? colors[0]
}

export function geometry(model, top) {
  const { data } = model
  const { parts: p } = data
  const color = palette(data)
  // Allocate final buffers once, without growing boxed arrays or copying them into Three.
  let faces = 0
  surface(data,top,()=>faces++)
  const points = new Float32Array(faces*12), normals = new Float32Array(faces*12)
  const colors = new Float32Array(faces*12), coords = new Float32Array(faces*8)
  const indices = faces*4 >= 65536 ? new Uint32Array(faces*6) : new Uint16Array(faces*6)
  let vertex = 0, index = 0
  surface(data, top, (i, face) => {
    const [x,y,z] = localCell(model,i)
    const c = color(p[i+3], p[i+4])
    const base = vertex
    for (let v = face * 4; v < face * 4 + 4; v++,vertex++) {
      const j = vertex*3
      points[j] = x + position.getX(v)
      points[j+1] = y + position.getY(v)
      points[j+2] = z + position.getZ(v)
      normals[j] = normal.getX(v)
      normals[j+1] = normal.getY(v)
      normals[j+2] = normal.getZ(v)
      coords[vertex*2] = uv.getX(v)
      coords[vertex*2+1] = uv.getY(v)
      c.toArray(colors,j)
    }
    indices[index++] = base
    indices[index++] = base+2
    indices[index++] = base+1
    indices[index++] = base+2
    indices[index++] = base+3
    indices[index++] = base+1
  })
  const mesh = new T.BufferGeometry()
  for (const [key, values] of Object.entries({position:points, normal:normals, color:colors, uv:coords})) {
    mesh.setAttribute(key, new T.BufferAttribute(values, key === 'uv' ? 2 : 3))
  }
  mesh.setIndex(new T.BufferAttribute(indices,1))
  return mesh
}

export function panels() {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 128
  const ctx = tile.getContext('2d')
  for (const [inset, color] of [[0,'#83909b'],[1,'#bbc3cc'],[3,'white'],[5,'#f4f6f9']]) {
    ctx.fillStyle = color
    ctx.fillRect(inset, inset, 128 - 2*inset, 128 - 2*inset)
  }
  return new T.MeshStandardMaterial({ vertexColors:true, map:new T.CanvasTexture(tile), roughness:.68 })
}

export function thumbnail({data, width, length}) {
  const canvas = document.createElement('canvas')
  canvas.width = 220
  canvas.height = 112
  const ctx = canvas.getContext('2d')
  const color = palette(data)
  const {parts:p, bounds:b} = data
  const scale = Math.min(96/length, 49/width)
  ctx.translate(110,56)
  ctx.scale(scale,scale)
  const cells = Array.from({length:p.length/5}, (_,i) => i*5)
  cells.sort((i,j) => p[i+1] - p[j+1])
  for (const i of cells) {
    ctx.fillStyle = color(p[i+3],p[i+4]).getStyle()
    ctx.fillRect(p[i+2]-b[2]-length, p[i]-b[0]-width,1.06,1.06)
  }
  return canvas
}
