import { readdirSync, statSync } from "node:fs";

import { readFileSync } from "node:fs";

export function inputFiles() {
  const {roots,sourceInputs}=JSON.parse(readFileSync("quality.json","utf8"));
  const files=new Set();
  function scan(path){
    const stat=statSync(path,{throwIfNoEntry:false});
    if(stat?.isDirectory()){
      for(const child of readdirSync(path,{withFileTypes:true})){
        if(child.isDirectory() && !["target","dist","node_modules",".git"].includes(child.name))
          scan(path+"/"+child.name);
        if(child.isFile()) files.add(path+"/"+child.name);
      }
    }else if(stat?.isFile()) files.add(path);
  }
  for(const path of [...roots,...sourceInputs])scan(path);
  return [...files].sort();
}

// Portable on Linux with Node 18, including atomic saves and newly added folders.
export function stamps() {
  const result=new Map();
  for (const file of inputFiles().concat("reports/quality/reviews.json","reports/quality/feedback.json")) {
    const stat=statSync(file,{throwIfNoEntry:false});
    if(stat) result.set(file,[stat.ino,stat.ctimeMs,stat.size].join("/"));
  }
  return result;
}

export function changes(before,after) {
  return [...new Set([...before.keys(),...after.keys()])].filter(f=>before.get(f)!==after.get(f));
}
