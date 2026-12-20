// Stable order for comparing reports across runs. Resolve from this file, independent of cwd.
import { readFileSync } from "node:fs";

export function* referenceShips() {
  for (const id of ["XS","finch","swift","kite","puffin","manta","M","meridian"]) {
    const path = new URL(`../assets/ships/${id}.json`, import.meta.url);
    yield JSON.parse(readFileSync(path, "utf8"));
  }
}
