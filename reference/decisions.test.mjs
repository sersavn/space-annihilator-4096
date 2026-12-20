import test from 'node:test'
import assert from 'node:assert/strict'
import { attack, callCrew, waitingPlace } from './decisions.mjs'
import { recorder, replay } from './recorder.mjs'

const ship = { id: 0, active: true, side: 1, x: 0, y: 0, z: 0 }
const enemy = { ...ship, id: 1, side: 2, z: 3 }
const hostile = (a, b) => a === 1 && b === 2

test('closest active hostile in 3D, stable ties, retarget or cease', () => {
  const ships = [ship, { ...ship, id: 4 }, { ...ship, id: 5, side: 3 },
    { ...enemy, id: 2, z: -3 }, enemy, { ...enemy, id: 3, z: 4 }]
  assert.equal(attack(ship, ships, hostile).target, 1)
  assert.equal(attack(ship, ships.reverse(), hostile).target, 1)
  assert.equal(attack(ship, ships.filter(s => s.id !== 1), hostile).target, 2)
  assert.equal(attack(ship, [{ ...enemy, active: false }], hostile), null)
})

const person = { id: 1, ship: 0, available: true, station: 5, cabin: 6 }
test('call only free reachable crew on the selected ship', () => {
  const crew = [person, { ...person, id: 2 }, { ...person, id: 3, ship: 1 },
    { ...person, id: 4, available: false }, { ...person, id: 5, task: 'repair' }]
  const cost = (m, dest) => dest === 8 ? [0, 7, 3, 1, 0, 0][m.id] : Infinity
  assert.equal(callCrew(0, 8, crew, cost).person, 2)
  crew[1].task = 'go'
  assert.equal(callCrew(0, 8, crew, cost).person, 1)
  assert.equal(callCrew(0, 9, crew, cost), null)
})

test('assigned station, cabin, then least occupied reachable place', () => {
  const places = [5,6,7,8,9].map(id => ({ id, ship: 0, occupants: 9-id, capacity: 5 }))
  const choose = () => waitingPlace(person, places, (_, id) => id === 9 ? Infinity : 1)
  assert.equal(choose(), 5)
  places[0].occupants = 5
  assert.equal(choose(), 6)
  places[1].occupants = 5
  assert.equal(choose(), 8)
})

test('bounded five-second clip, JSON replay, divergence and independent summaries', () => {
  const rows = []
  const log = recorder(row => rows.push(row))
  const state = { ...ship }
  const step = (s, dx) => {
    s.z += dx
    return attack(s, [enemy, { ...enemy, id: 2, z: 80 }], hostile)
  }
  for (let i = 0; i < 360; i++) {
    if (i === 10) log.start(state)
    log.record(1, step(state, 1), { moving: 1, firingShips: 0, firingGuns: 0,
      damaged: 0, projectiles: 0, tickMs: i === 59 ? 24 : 1 })
  }
  const clip = JSON.parse(JSON.stringify(log.take()))
  assert.equal(rows.length, 6)
  assert.equal(rows[0].peakTickMs, 24)
  assert.equal(rows[1].peakTickMs, 1)
  assert.equal(clip.frames.length, 300)
  assert.equal(replay(clip, step).z, 310)
  clip.frames[1].input = 100
  assert.throws(() => replay(clip, step), /tick 11/)
})
