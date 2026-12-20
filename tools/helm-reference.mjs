// Optional cross-check against the sibling original, outside the engine build.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {shipStats} from '../../space-annihilator/src/game/ship/index.js'
import {Outbound} from '../../space-annihilator/src/game/sector/index.js'
import {FirstDelivery} from '../../space-annihilator/src/firstDelivery.js'
import {StoryCombat} from '../../space-annihilator/src/storyCombat.js'

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const asset = path => read('../../space-annihilator/' + path)
const hz = 60

function intercept() {
  const story = FirstDelivery.atIntercept(asset('src/storyFinch.json'), Outbound.beforeIntercept())
  story.account.salvage(20)
  assert.ok(story.account.hirePilot())
  story.tick(2.1)
  story.tick(11)
  story.combat = new StoryCombat(story, asset('public/ships/XS.json'), () => 0.5)
  const {mass, thrust} = shipStats(story.ship)
  assert.equal(mass, 68235)
  assert.equal(thrust, 432000)
  assert.equal(story.combat.helm.yawFactors[0], 1)
  assert.deepEqual(story.ship.data.bounds, [5, -1, 3, 15, 6, 18])
  story.combat.toggleMount(0)
  story.combat.roll = () => 20
  return story
}

// Positions in metres relative to Finch at tick zero. Record only the
// opponent as input. Its radial speed is resolved on the pre-step bearing.
const track = ['tick,x,z,radialSpeed,travel']
function step(story, tick) {
  const h = story.combat.helm
  const before = h.angle
  story.tick(1 / hz)
  if (tick < 90) return
  const pilot = story.combat.crew[0][1]
  assert.equal(pilot.hp, 10)
  assert.ok(pilot.panic > 0)
  const turn = h.angle - before
  const speed = h.enemySpeed * Math.cos(turn) + h.enemyOrbit * Math.sin(turn)
  const values = [h.enemyX, h.enemyZ - h.distance - h.centerOffset, speed, h.enemyTravel]
  track.push([tick, ...values.map(v => v.toFixed(12))].join(','))
}

function replay(fixed) {
  const story = intercept()
  const combat = story.combat
  const checkpoints = []
  let tick = 0
  function advance(ticks, command) {
    if (fixed) {
      for (let i = 0; i < ticks; i++) step(story, tick + i + 1)
    } else story.tick(ticks / hz)
    tick += ticks
    const {speed, travel, orbitSpeed, heading} = combat.helm
    checkpoints.push({tick, command, mode: combat.mode, seated: story.seated,
      speed, travel, orbitSpeed, heading, angle: combat.angle, enemyLost: combat.enemy.lost.length})
  }
  combat.controls = {thrust: 1}
  advance(42, combat.controls)
  assert.ok(combat.helm.speed > 3)
  combat.controls = {brake: true}
  advance(48, combat.controls)
  assert.equal(combat.helm.speed, 0)
  combat.cycleMode()
  assert.equal(combat.mode, 'pilot')
  story.use()
  assert.ok(!story.seated)
  advance(120, {pilot: true, leaveSeat: true})
  assert.ok(combat.enemy.lost.length > 0 && combat.angle !== 0)
  assert.equal(combat.mode, 'pilot')
  story.account.hired = []
  combat.selectMode('manual')
  combat.selectMode('pilot')
  assert.equal(combat.mode, 'manual')
  return {checkpoints, modeWithoutPilot: combat.mode}
}

const sample = {hz, originalCalls: replay(false), fixedSteps: replay(true)}
// Avoid recording machine-specific last bits of trigonometric functions.
const rounded = JSON.stringify(sample, (_, v) => typeof v === 'number' ? +v.toFixed(12) : v, 2)
if (process.argv.includes('--track')) console.log(track.join('\n'))
else if (process.argv.includes('--print')) console.log(rounded)
else {
  assert.deepEqual(JSON.parse(rounded), read('../reference/helm.json'))
  assert.equal(track.join('\n') + '\n', readFileSync(new URL('../reference/wren.csv', import.meta.url), 'utf8'))
  console.log('Helm reference matches both schedules')
}
