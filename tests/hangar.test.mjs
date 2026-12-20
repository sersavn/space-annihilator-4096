import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { files, profile, cabin, surface, localCell } from '../game/ships/catalog.mjs'

const json = path => JSON.parse(readFileSync(new URL('../'+path, import.meta.url),'utf8'))
const spec = json('game/ships/properties.json')

// Captured from Space Annihilator shipStats(makeShip(data)), intact stock hulls.
const drives = {
  Wren: [36150, 27000], Finch: [51375, 486000], Swift: [259500, 2268000],
  Kite: [351350, 3888000], Puffin: [385700, 1728000], Manta: [302237.5, 1215000],
  Shrike: [876435, 8100000], Meridian: [4739725, 38880000]
}

test('hangar drives match all eight original blueprints', () => {
  const actual = {}
  for (const file of files) {
    const data = json('assets/ships/'+file+'.json')
    const { name, mass, thrust, width, height, length } = profile(data,spec)
    actual[name] = [mass,thrust]
    assert.ok(Math.min(width,height,length)>0)
    let faces = 0
    surface(data,Infinity,() => faces++)
    assert.ok(faces > 0 && faces < 6*data.parts.length/5)
  }
  assert.deepEqual(actual,drives)
})

test('a cut exposes a new roof and preserves cells at negative coordinates', () => {
  const hull = { bounds:[-1,-1,-1,0,1,0], parts:[-1,-1,-1,0,-1,-1,0,-1,0,-1] }
  const faces = top => {
    const result = []
    surface(hull,top,(i,side) => result.push([i,side]))
    return result
  }
  assert.equal(faces(0).length,10)
  assert.deepEqual(faces(-1),[0,1,2,3,4,5].map(side => [0,side]))
  assert.deepEqual(faces(-2),[])
})

test('an asymmetric module shifts the pivot towards its mass', () => {
  const data = { name:'XS - Offset', bounds:[0,-1,0,2,1,2],
    modules:[{name:'Engine', massPerVolume:2400}],
    parts:[0,-1,0,0,-1, 1,0,1,0,0] }
  const ship = profile(data,spec)
  assert.deepEqual(ship.centerOfMass,[.625,.125,.625])
  assert.deepEqual(localCell(ship,0),[-.375,-.375,-.375])
  assert.deepEqual(localCell(ship,5),[.125,.125,.125])
})

test('all eight hulls roll around their mass centre', () => {
  for (const file of files) {
    const data = json('assets/ships/'+file+'.json')
    const ship = profile(data,spec)
    const moment = [0,0,0]
    for (let i = 0; i < data.parts.length; i+=5) {
      const mod = data.modules[data.parts[i+4]]
      const kg = (mod?.massPerVolume ?? spec.moduleKgPerM3[mod?.name] ?? spec.hullKgPerM3)/8
      const [x,y,z] = localCell(ship,i)
      // A quarter-turn about local Z maps (x,y,z) to (-y,x,z).
      moment[0] -= kg*y
      moment[1] += kg*x
      moment[2] += kg*z
    }
    assert.ok(Math.hypot(...moment)/ship.mass < 1e-9,ship.name)
  }
})

test('all eight helms use the blueprint spawn relative to the mass centre', () => {
  for (const file of files) {
    const data = json('assets/ships/'+file+'.json')
    const ship = profile(data,spec)
    const { seats, helm } = cabin(ship)
    assert.equal(seats.length, 3 * data.seats.length)
    assert.equal(helm, ({ M:1, meridian:3 })[file] ?? 0)
    for (let i=0; i<3; i++) {
      const coordinate = seats[3*helm+i] + ship.centerOfMass[i]
      assert.ok(Math.abs(coordinate * 2 - data.start[i]) < 1e-10)
    }
  }
})
