import {worldMeasurements} from "./performance.mjs";
import { inputFiles } from "./watch/inputs.mjs";
import { record } from "./change/impact.mjs";
import {execute} from "./execute.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readTap } from "./model.mjs";
import {config} from "../../quality-kit/architecture.mjs";

export function fingerprint(map) {
  const hash=createHash("sha256");
  for(const file of inputFiles()){
    const bytes=readFileSync(file);
    hash.update(file).update("\0").update(String(bytes.length)).update("\0").update(bytes);
    if(map) record(map,file,bytes);
  }
  return hash.digest("hex").slice(0,16);
}

export const suites=["architecture","isolation","ownership","report",...config.checks.map(c=>c.id)];
export function readRust(log){
  return [...log.matchAll(/^test (.+?) \.\.\. (ok|FAILED|ignored)\b/gm)].map(([,name,result])=>
    ({name:name.replace(/ \(line \d+\) - compile fail$/, " - compile fail"),status:result==="ok"?"pass":result==="FAILED"?"fail":"skip"}));
}

export function collect(mode,dir,affected,analysis){
  const runs={};
  function save(id,command,ok,output,tests=[],ms=0){
    writeFileSync(dir+"/"+id+".txt",output);
    const status=ok?"pass":"fail";
    runs[id]={command,tests,status,ms};
    console.log(status.toUpperCase(),id,tests.length||"",ms+" ms");
    if(!ok) console.error(output.slice(-1200));
  }
  const {testSources,...report}=analysis;
  const log=JSON.stringify(report,null,2);
  save("report","Структура модулей",!analysis.issues.some(i=>i.rule==="syntax"),log);
  save("architecture","npm run check:architecture",!analysis.issues.length,log);
  const ownership=analysis.issues.filter(i=>["exposed","syntax","missing-owner"].includes(i.rule));
  save("isolation","Проверка платформенных API",!analysis.issues.some(i=>["host-api","nondeterministic","syntax","unclassified"].includes(i.rule)),log);
  save("ownership","World, World3d, Blueprint, Flight, Crew, Interior, Sortie, Body, Inertia · видимость полей",!ownership.length,log);
  const rank=c=>c.command.some(arg=>affected.includes(arg)) || c.id==="rust" && affected.some(f=>f.endsWith(".rs"));
  for(const {id,command,timeout=120000} of [...config.checks].sort((a,b)=>Number(rank(b))-Number(rank(a)))){
    if(mode==="fast" && ["performance","ships","wasm","websafe","helmParity"].includes(id)) continue;
    const start=Date.now();
    const {ok,output}=execute(command,dir+"/"+id+".txt",timeout);
    const tap=["analysis","reference","dashboard","hangar"].includes(id);
    const tests=id==="rust"?readRust(output):tap?readTap(output):[];
    const valid=!(tap||id==="rust") || tests.length && tests.every(t=>t.status==="pass");
    const worlds=worldMeasurements(output);
    const complete=!["performance","finchInterior"].includes(id) || (
      worlds.map(w=>w.ships).join() === "2,16,64,256,1024,4096" &&
      worlds.every(w=>w.bytes>0 && w.median>=0 && w.p95>=w.median && w.p99>=w.p95 && Number.isFinite(w.p99)));
    const measured=id!=="performance" || (
      /^movement (\d+) ([\d.]+) ([\d.]+) ([\d.]+) (\d+)$/m.test(output) &&
      /^helm manual [\d.]+ [\d.]+$/m.test(output) && /^helm pilot [\d.]+ [\d.]+$/m.test(output));
    save(id,command.join(" "),ok && valid && measured && complete,output,tests,Date.now()-start);
  }
  return runs;
}
