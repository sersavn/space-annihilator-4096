import { performance } from 'node:perf_hooks'
import { attack } from './decisions.mjs'

const count = Number(process.argv[2] ?? 4096)
if (!Number.isInteger(count) || count < 2 || count > 4096 || count % 2) {
  throw new Error('Use an even ship count between 2 and 4096')
}
const width = Math.ceil(Math.sqrt(count / 2))
const ships = Array.from({ length: count }, (_, id) => {
  const slot = Math.floor(id / 2)
  return { id, side: id % 2, active: true, x: slot % width * 100,
    y: Math.floor(slot / width) * 100, z: id % 2 * 1000 }
})
const hostile = (a, b) => a !== b
function sweep() {
  const start = performance.now()
  const orders = ships.map(ship => attack(ship, ships, hostile))
  const elapsed = performance.now() - start
  if (orders.some((order, id) => order.target !== (id ^ 1))) throw new Error('Wrong target')
  return elapsed
}
const coldMs = sweep()
const runsMs = Array.from({ length: 5 }, sweep)
console.log(JSON.stringify({ scenario: 'two-planes-v1', node: process.version, count,
  candidatesPerSweep: count * (count - 1), coldMs, runsMs }))
