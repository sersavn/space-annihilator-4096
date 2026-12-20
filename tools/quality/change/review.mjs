import {evaluateReview} from "./evaluate.mjs";
export {evaluateReview};
import { readRust } from "../collect.mjs";
import { readTap } from "../model.mjs";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { impact } from "./impact.mjs";

const out="reports/quality";
const read=(file, fallback)=>existsSync(file)?JSON.parse(readFileSync(file,"utf8")):fallback;

function confirms(entry, stage, status) {
  const log=entry[stage]?.log;
  if (log!==entry.id+"-"+stage+".txt" || !/^[a-z0-9_-]+$/.test(entry.id)) return false;
  const path=out+"/regressions/"+log;
  if (!existsSync(path)) return false;
  const parse=entry.suite==="rust"?readRust:readTap;
  const matches=parse(readFileSync(path,"utf8")).filter(t=>t.name===entry.name);
  return matches.length===1 && matches[0].status===status;
}

export function testHash(map,file,name){
  if(!file.endsWith(".rs"))return map.hashes[file];
  const module=file.replace(/^(?:(?:engine|game|presentation)\/)?src\//,"").replace(/\.rs$/,"").replaceAll("/","::");
  if(!name.startsWith(module+"::"))return undefined;
  return map.testHashes[file.slice(0,-3)+"/"+name.split("::").at(-1)];
}

export function regressionCases(map,runs,stale) {
  const dir=out+"/regressions";
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f=>f.endsWith(".json")).map(file=>{
    const entry=read(dir+"/"+file);
    const suite=entry.suite;
    const matches=runs[suite]?.tests?.filter(t=>t.name===entry.name)??[];
    const verified=!!entry.green && entry.green.signature!==entry.red.signature &&
      !!entry.testHash && testHash(map,entry.file,entry.name)===entry.testHash && !stale && matches.length===1 &&
      matches[0].status==="pass" && runs[suite].status==="pass" &&
      confirms(entry,"red","fail") && confirms(entry,"green","pass");
    return {...entry,verified};
  });
}

export function changeReport({map,signature,snapshot,live,stale,items}) {
  const file=out+"/baseline-"+snapshot.mode+".json";
  const base=read(file,read(out+"/before.json",null));
  const same=base?.signature===signature;
  const from=same?base.previous:base;
  const diff=impact(from,map);
  const cases=regressionCases(map,snapshot.runs,stale);
  const input=read(out+"/feedback.json",{reviews:[]});
  const review=evaluateReview(input,signature,items,cases);
  const current={signature,...map,structure:snapshot.structure};
  if(live && !stale) {
    const previous=from && {...from,previous:undefined};
    writeFileSync(file,JSON.stringify({...current,previous}));
  }
  const summary={signature,from:from?.signature,diff,cases,review,
    beforeStructure:from?.structure};
  writeFileSync(out+"/review-request.json",JSON.stringify({
    signature, from:from?.signature, files:diff?.rows.map(r=>r.file),tests:diff?.tests,
    lenses:["architecture","correctness","simplicity","performance"],
    template:{signature,author:"",reviewer:"",lens:"correctness",verdict:"",evidence:"",findings:[]}
  },null,2));
  return summary;
}
