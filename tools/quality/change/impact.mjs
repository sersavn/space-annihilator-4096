import { createHash } from "node:crypto";
export function sourceMap(analysis) {
  const imports={};
  for(const {from,to} of analysis.edges) (imports[from]??=[]).push(to);
  const testHashes={};
  for(const [key,bodies] of Object.entries(analysis.testSources)){
    if(bodies.length===1) testHashes[key]=createHash("sha256").update(bodies[0]).digest("hex");
  }
  return {imports,hashes:{},lines:{},tests:analysis.tests,testHashes};
}

export function record(map,file,bytes) {
  map.hashes[file] = createHash("sha256").update(bytes).digest("hex");
  if (/\.(?:[cm]?[jt]sx?|css|rs|wgsl)$/.test(file))
    map.lines[file] = bytes.toString().trimEnd().split("\n").length;
}

export function impact(base, now) {
  if (!base) return null;
  const paths = new Set([...Object.keys(base.hashes),...Object.keys(now.hashes)]);
  const changed = [...paths].filter(f=>base.hashes[f]!==now.hashes[f]);
  const reverse = new Map();
  for (const graph of [base.imports,now.imports])
    for (const [file,imports] of Object.entries(graph))
      for (const dep of imports) {
        if (!reverse.has(dep)) reverse.set(dep,new Set());
        reverse.get(dep).add(file);
      }
  const tests = f=>/\.test\.mjs$/.test(f) || now.tests?.includes(f);
  const rows = changed.map(file=>{
    const queue = [file], visited = new Set(queue);
    for (const f of queue) for (const next of reverse.get(f)??[]) {
      if (!visited.has(next)) { visited.add(next); queue.push(next); }
    }
    const direct = reverse.get(file)?.size ?? 0;
    return {file, kind:!base.hashes[file]?"added":!now.hashes[file]?"deleted":"edited",
      delta:(now.lines[file]??0)-(base.lines[file]??0),
      direct, downstream:queue.slice(1), tests:queue.filter(f=>tests(f)&&now.hashes[f])};
  });
  return { rows, tests:[...new Set(rows.flatMap(r=>r.tests))].sort(),
    indirect:[...new Set(rows.flatMap(r=>r.downstream))].filter(f=>!changed.includes(f)).sort() };
}
