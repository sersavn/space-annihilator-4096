import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { files, profile, surface } from '../web/hangar/catalog.mjs'

const json = path => JSON.parse(readFileSync(new URL('../'+path, import.meta.url),'utf8'))
const spec = json('web/hangar/properties.json')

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
