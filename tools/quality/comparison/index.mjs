import {spawnSync} from "node:child_process";

function git(...args) {
  const run=spawnSync("git",args,{encoding:"utf8"});
  return run.status===0 ? run.stdout.trim() : null;
}

export function revision() {
  const head=git("rev-parse","--verify","HEAD");
  if(!head) return {};
  const parent=git("rev-parse","--verify",head+"^1");
  const clean=git("status","--porcelain","--untracked-files=all","--",
    ".")==="";
  return {head,parent,clean};
}

// A run's commit field is only its checkout context. Dirty runs must never
// replace the measurements for the commit they were developed on top of.
export function comparisonData(history,current,refs) {
  const rows=history.filter(row=>row.mode===current.mode && row.scoring?.scores);
  const commits=new Map();
  for(const row of rows){
    for(const sha of [row.verifiedCommit,row.published,...(row.verifiedAliases??[])]){
      if(sha) commits.set(sha,row);
    }
  }
  const previous=rows.filter(row=>row.time!==current.time).at(-1);
  const first=rows[0];
  const base=commits.get(refs.head);
  const comparable=!current.stale && base?.scoring.version===current.scoring.version;
  return {
    comparison:comparable ? base?.scoring.scores : undefined,
    baselines:{head:refs.head,parent:refs.parent,first,previous,commits:Object.fromEntries(commits)},
  };
}

// Import the counts printed by older report versions. Never infer zeroes from missing lines.
export function legacyCounts(text) {
  const fields={fileLines:"Large files",functionLines:"Long functions",dependencies:"High dependency counts",
    flatFiles:"Flat files in src",missingApis:"Missing public APIs",folderFiles:"Crowded folders"};
  const result={};
  for(const [key,label] of Object.entries(fields)){
    const match=text.match(new RegExp(label+" — ([0-9]+)"));
    if(match) result[key]=Number(match[1]);
  }
  return result;
}
