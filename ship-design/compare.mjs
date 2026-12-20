// Compare reversible geometry layouts, independent of the shape of damage.
// Node only. Coordinates and (material, module) are part of the identity.
import { referenceShips } from "./fixtures.mjs";
import assert from "node:assert/strict";

const axes = [0, 1, 2];
const orders = axes.flatMap(a => axes.filter(b => b !== a).map(b => [a, b, 3 - a - b]));
const key = p => p.join(",");
const brick = (x, edge) => edge === Infinity ? 0 : Math.floor(x / edge);

function merge(boxes, axis, edge) {
  const groups = new Map();
  for (const box of boxes) {
    const {start, size, tag} = box;
    const id = [tag, brick(start[axis], edge)];
    for (const i of axes) if (i !== axis) id.push(start[i], size[i]);
    const group = key(id);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(box);
  }
  const result = [];
  for (const row of groups.values()) {
    row.sort((a,b) => a.start[axis] - b.start[axis]);
    let prior;
    for (const box of row) {
      if (prior && prior.start[axis] + prior.size[axis] === box.start[axis]) {
        prior.size[axis] += box.size[axis];
      } else {
        prior = { start: box.start, size: box.size.slice(), tag: box.tag };
        result.push(prior);
      }
    }
  }
  return result;
}

function check(boxes, source, edge) {
  const pending = new Map(source);
  for (const { start, size, tag } of boxes) {
    for (const i of axes)
      assert.equal(brick(start[i], edge), brick(start[i]+size[i]-1, edge));
    for (let x = 0; x < size[0]; x++)
      for (let y = 0; y < size[1]; y++)
        for (let z = 0; z < size[2]; z++) {
          const id = key([start[0]+x, start[1]+y, start[2]+z]);
          assert.equal(pending.get(id), tag);
          pending.delete(id);
        }
  }
  assert.equal(pending.size, 0);
}

function best(cells, source, edge) {
  let count = Infinity;
  for (const order of orders) {
    const boxes = order.reduce((prev, axis) => merge(prev, axis, edge), cells);
    check(boxes, source, edge);
    count = Math.min(count, boxes.length);
  }
  return count;
}

console.log("Hull | Cells | Whole | 4³ | 8³ | 16³ | Cells / whole box");
for (const { name, parts } of referenceShips()) {
  const cells = [];
  for (let i = 0; i < parts.length; i += 5) {
    cells.push({start: parts.slice(i,i+3), size:[1,1,1], tag:key(parts.slice(i+3,i+5))});
  }
  const source = new Map(cells.map(c => [key(c.start), c.tag]));
  assert.equal(source.size, cells.length);
  const counts = [Infinity,4,8,16].map(edge => best(cells,source,edge));
  console.log([name,cells.length,...counts,(cells.length/counts[0]).toFixed(2)].join(" | "));
}
