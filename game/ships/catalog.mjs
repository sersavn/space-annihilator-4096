export const files = ['XS', 'finch', 'swift', 'kite', 'puffin', 'manta', 'M', 'meridian']

// Per hull, with two XS, four S and two M types in the stock catalog.
export const fleetWeights = {XS:2,S:1,M:1}

// Blueprint coordinates identify the lower corner of a half-metre cell.
const cellCenter = coordinate => (coordinate + .5) / 2

export function cellMass(module,spec) {
  const density = module?.massPerVolume ?? spec.moduleKgPerM3[module?.name]
  return (Number.isFinite(density) && density > 0 ? density : spec.hullKgPerM3) / 8
}

// Intact ships only. Each module cell replaces one 0.5 m hull cube.
export function profile(data, spec) {
  const { parts, bounds, modules } = data
  const [size, name] = data.name.split(' - ')
  const [width, height, length] = bounds.slice(3).map((max, i) => (max - bounds[i]) / 2)
  const moment = [0,0,0]
  let mass = 0, thrust = 0
  for (let i = 4; i < parts.length; i += 5) {
    const module = modules[parts[i]]
    const kg = cellMass(module,spec)
    mass += kg
    for (let axis = 0; axis < 3; axis++) {
      moment[axis] += kg * cellCenter(parts[i-4+axis])
    }
    if (module?.name === 'Engine') thrust += spec.thrustNewtonsPerM3 / 8
  }
  if (!(mass > 0) || !Number.isFinite(mass)) throw Error('Некорректная масса корабля')
  const centerOfMass = moment.map(value => value / mass)
  return { data, name, size, width, height, length, mass, thrust, centerOfMass }
}

// The full intact hull defines the origin even when inspecting a cutaway.
export function localCell({data, centerOfMass}, i) {
  return [
    cellCenter(data.parts[i]) - centerOfMass[0],
    cellCenter(data.parts[i+1]) - centerOfMass[1],
    cellCenter(data.parts[i+2]) - centerOfMass[2]
  ]
}

// Pad all six sides so neighbours never wrap across rows, even at negative Y.
export function surface({ parts, bounds }, top, emit) {
  const [x0, y0, z0, x1, y1, z1] = bounds
  const row = x1 - x0 + 2, plane = row * (y1 - y0 + 2)
  const occupied = new Uint8Array(plane * (z1 - z0 + 2))
  const steps = [1, -1, row, -row, plane, -plane]
  const key = i => parts[i] - x0 + 1 + row * (parts[i+1] - y0 + 1) + plane * (parts[i+2] - z0 + 1)
  for (let i = 0; i < parts.length; i += 5) {
    if (parts[i+1] <= top) occupied[key(i)] = 1
  }
  for (let i = 0; i < parts.length; i += 5) {
    if (parts[i+1] > top) continue
    const cell = key(i)
    for (let side = 0; side < 6; side++) {
      if (!occupied[cell + steps[side]]) emit(i, side)
    }
  }
}

// Seat anchors are already fractional blueprint positions, unlike cell corners.
export function cabin({ data, centerOfMass }) {
  const anchors = data.seats ?? [data.start]
  const helm = anchors.findIndex(p => p.slice(0,3).every((v,i) => v === data.start[i]))
  if (helm < 0) throw Error('Стартовое кресло отсутствует в чертеже')
  const seats = anchors.flatMap(p => p.slice(0,3).map((v,i) => v / 2 - centerOfMass[i]))
  return { seats, helm }
}

// Collision records and visible meshes share the same door index.
export function deckLayout(model) {
  const { data,centerOfMass } = model
  const ids = new Map()
  const doors = data.doors.map((points,index)=>{
    for (const point of points) ids.set(point.join(),index+1)
    return []
  })
  const cells = [], hull = [], glass = []
  for (let i=0; i<data.parts.length; i+=5) {
    const part = data.parts.slice(i,i+5)
    const [x,y,z] = part
    const hatch = ids.get([x,y,z].join())
    const stair = data.rooms[[x,y+1,z]] === 'Stairwell'
    cells.push(...localCell(model,i),hatch ?? (stair ? -1 : 0))
    const group = hatch ? doors[hatch-1] : part[3] === 3 && part[4] < 0 ? glass : hull
    group.push(...part)
  }
  for (const {x,z,bottom,top} of data.lifts) {
    for (const y of [bottom,top]) {
      for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++) {
        cells.push((x+i)/2-centerOfMass[0],cellCenter(y-1)-centerOfMass[1],(z+j)/2-centerOfMass[2],-2)
      }
    }
  }
  return { cells, hull, glass, doors, door:doors[0] }
}
