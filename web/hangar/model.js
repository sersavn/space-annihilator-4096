import * as T from 'three'
import { surface } from './catalog.mjs'

const cube = new T.BoxGeometry(.5, .5, .5)
const { position, normal, uv } = cube.attributes

function palette({ modules, appearance: a }) {
  const hull = [a?.wall ?? '#c3d1de', '#677a93', '#36485e', '#29bcdf']
  const colors = [...hull, ...modules.map(m => m.color ?? '#e3a54a')].map(c => new T.Color(c))
  return (material, module) => colors[module < 0 ? material : module + 4] ?? colors[0]
}

export function geometry({ data }, top) {
  const { parts: p, bounds: b } = data
  const center = b.slice(3).map((max, i) => (max + b[i] - 1) / 4)
  const color = palette(data)
  const points = [], normals = [], colors = [], coords = [], indices = []
  surface(data, top, (i, face) => {
    const c = color(p[i+3], p[i+4])
    const base = points.length / 3
    for (let v = face * 4; v < face * 4 + 4; v++) {
      points.push(p[i]/2 - center[0] + position.getX(v),
        p[i+1]/2 - center[1] + position.getY(v), p[i+2]/2 - center[2] + position.getZ(v))
      normals.push(normal.getX(v), normal.getY(v), normal.getZ(v))
      coords.push(uv.getX(v), uv.getY(v))
      colors.push(c.r, c.g, c.b)
    }
    indices.push(base, base+2, base+1, base+2, base+3, base+1)
  })
  const mesh = new T.BufferGeometry()
  for (const [key, values] of Object.entries({position:points, normal:normals, color:colors, uv:coords})) {
    mesh.setAttribute(key, new T.Float32BufferAttribute(values, key === 'uv' ? 2 : 3))
  }
  mesh.setIndex(indices)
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
