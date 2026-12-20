// Reference scan. IDs are stable integers. Infinity means unreachable.
/**
 * @typedef {{id:number,x:number,y:number,z:number,side:number,active:boolean}} Ship
 * @typedef {{id:number,ship:number,available:boolean,task?:unknown,station?:number,cabin?:number}} Member
 * @typedef {(member:Member, destination:number)=>number} RouteCost
 */

/**
 * @template {{id:number}} T
 * @param {readonly T[]} items
 * @param {(item:T)=>number} score
 */
function minimum(items, score) {
  let best = null
  let cost = Infinity
  for (const item of items) {
    const value = score(item)
    if (!Number.isFinite(value) || value < 0) continue
    if (!best || value < cost || (value === cost && item.id < best.id)) {
      best = item
      cost = value
    }
  }
  return best
}

/**
 * @param {Ship} ship
 * @param {readonly Ship[]} ships
 * @param {(a:number,b:number)=>boolean} hostile
 */
export function attack(ship, ships, hostile) {
  if (!ship.active) return null
  const target = minimum(ships, other => {
    if (!other.active || other.id === ship.id || !hostile(ship.side, other.side)) return Infinity
    return (ship.x - other.x) ** 2 + (ship.y - other.y) ** 2 + (ship.z - other.z) ** 2
  })
  return target ? { ship: ship.id, target: target.id } : null
}

// The caller supplies the current route field and commits orders before the next call.
/**
 * @param {number} shipId
 * @param {number} destination
 * @param {readonly Member[]} crew
 * @param {RouteCost} routeCost
 */
export function callCrew(shipId, destination, crew, routeCost) {
  const person = minimum(crew, member =>
    member.ship === shipId && member.available && member.task == null
      ? routeCost(member, destination) : Infinity)
  return person ? { person: person.id, ship: shipId, destination } : null
}

/**
 * @param {Member} member
 * @param {readonly {id:number,ship:number,occupants:number,capacity:number}[]} places
 * @param {RouteCost} routeCost
 */
export function waitingPlace(member, places, routeCost) {
  if (!member.available || member.task != null) return null
  const options = places.filter(place => place.ship === member.ship &&
    place.occupants < place.capacity && Number.isFinite(routeCost(member, place.id)))
  for (const id of [member.station, member.cabin]) {
    if (id !== undefined && options.some(place => place.id === id)) return id
  }
  return minimum(options, place => place.occupants)?.id ?? null
}
