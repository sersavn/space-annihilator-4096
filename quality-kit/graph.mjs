import { posix as path } from "node:path";
export function resolve(file, spec, files) {
  const name = spec.split(/[?#]/)[0];
  if (!name.startsWith(".") && !name.startsWith("/")) return null;
  const target = path.normalize(
    name.startsWith("/") ? name.slice(1) : path.join(path.dirname(file), name),
  );
  return (
    [
      target,
      ...[".js", ".ts", ".mjs", ".jsx", ".tsx", "/index.js", "/index.ts"].map(
        (ext) => target + ext,
      ),
    ].find((f) => files.has(f)) ?? target
  );
}

// Report each cyclic edge so adding an edge inside a legacy cycle still fails.
export function cycles(edges, rule, report) {
  const graph = new Map();
  for (const { from, to } of edges) {
    if (!graph.has(from)) graph.set(from, new Set());
    graph.get(from).add(to);
  }
  for (const { from, to, file, line } of edges) {
    const queue = [[to]],
      seen = new Set([to]);
    for (const chain of queue) {
      const last = chain.at(-1);
      if (last === from) {
        report(
          file,
          line,
          rule,
          from + " -> " + to,
          [from, ...chain].join(" -> "),
        );
        break;
      }
      for (const next of graph.get(last) ?? [])
        if (!seen.has(next)) {
          seen.add(next);
          queue.push([...chain, next]);
        }
    }
  }
}

