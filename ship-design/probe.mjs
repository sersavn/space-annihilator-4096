// Static geometry study. No weapon logic, timing or runtime dependencies.
import { referenceShips } from "./fixtures.mjs";
import assert from "node:assert/strict";

const radius = 10;
const key = point => point.join(",");
const block = point => key(point.map(x => Math.floor(x / 8)));
const pairs = [[0, -1], [0, 1], [1, -1], [1, 1], [2, -1], [2, 1]];

function components(points) {
  const remaining = new Set(points.map(key));
  const groups = [];
  for (const start of points) {
    if (!remaining.delete(key(start))) continue;
    const queue = [start];
    for (const point of queue) {
      for (const [axis, step] of pairs) {
        const next = point.slice();
        next[axis] += step;
        if (remaining.delete(key(next))) queue.push(next);
      }
    }
    groups.push(queue);
  }
  return groups.sort((a, b) => b.length - a.length);
}

// Deletion can split a component or erase it. Counting the net difference
// would hide splits when an unrelated small part disappears in the same hit.
function splitCount(before, after) {
  const owner = new Map();
  before.forEach((group, id) => {
    for (const point of group) owner.set(key(point), id);
  });
  const survivors = new Set();
  for (const group of after) {
    const parent = owner.get(key(group[0]));
    assert.notEqual(parent, undefined);
    assert.ok(group.every(p => owner.get(key(p)) === parent));
    survivors.add(parent);
  }
  return after.length - survivors.size;
}

function cut(points, center) {
  const removed = [], kept = [];
  for (const p of points) {
    const d2 = p.reduce((sum, x, i) => sum + (x - center[i]) ** 2, 0);
    (d2 <= radius ** 2 ? removed : kept).push(p);
  }
  return { cells: removed.length, blocks: new Set(removed.map(block)).size, kept };
}

// Choose the occupied column nearest to the projected bounding-box centre.
// Lexicographic tie-break. Approach along +Z (bow) or +X (side).
function entry(points, axis) {
  const plane = [0, 1, 2].filter(i => i !== axis);
  const mid = plane.map(i => {
    let lo = Infinity, hi = -Infinity;
    for (const p of points) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
    return (lo + hi) / 2;
  });
  const distance = p => plane.reduce((v, i, j) => v + (p[i] - mid[j]) ** 2, 0);
  const [u, v] = plane;
  return points.reduce((a, b) => {
    const order = distance(a) - distance(b) || a[u]-b[u] || a[v]-b[v] || a[axis]-b[axis];
    return order <= 0 ? a : b;
  });
}

function inspect({ parts, name }) {
  const points = [];
  for (let i = 0; i < parts.length; i += 5) points.push(parts.slice(i, i + 3));
  assert.equal(new Set(points.map(key)).size, points.length);
  const before = components(points);
  for (const axis of [2, 0]) {
    const center = entry(points, axis);
    const { cells, blocks, kept } = cut(points, center);
    const after = components(kept);
    assert.equal(cut(kept, center).cells, 0);
    assert.equal(after.reduce((a,b) => a+b.length, 0) + cells, points.length);
    console.log([name,points.length,axis === 2 ? "−Z" : "−X",key(center),cells,
      (100*cells/points.length).toFixed(2),blocks,before.length,after.length,splitCount(before,after),after[0]?.length ?? 0].join(" | "));
  }
}

const near = [];
for (let x = -radius; x <= radius; x++)
  for (let y = -radius; y <= radius; y++)
    for (let z = -radius; z <= radius; z++) near.push([x, y, z]);
const atOrigin = points => cut(points, [0,0,0]).cells;
assert.equal(atOrigin(near), 4169);
assert.equal(atOrigin(near.filter(p => p[2] >= 0)), 2243);
assert.equal(atOrigin(near.filter(p => p[2] === 0)), 317);

// Two 10³ bodies connected by a 21-cell beam. Only the beam is inside the cut.
const bridge = [];
for (let x = -20; x <= 20; x++) {
  const width = Math.abs(x) <= radius ? 1 : 10;
  for (let y = 0; y < width; y++)
    for (let z = 0; z < width; z++) bridge.push([x,y,z]);
}
const sizes = groups => groups.map(group => group.length);
assert.deepEqual(sizes(components(bridge)), [2021]);
const halves = components(cut(bridge, [0,0,0]).kept);
assert.deepEqual(sizes(halves), [1000,1000]);
assert.equal(splitCount(components(bridge), halves), 1);
const withIsland = bridge.concat([[0, 5, 0]]);
assert.equal(splitCount(components(withIsland), components(cut(withIsland,[0,0,0]).kept)), 1);
console.log("Hull | Total | From | Hit cell | Cut | % | Blocks | Before | After | Extra pieces | Largest");
for (const ship of referenceShips()) inspect(ship);
