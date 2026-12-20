import {architecture,printArchitecture,config} from "../../quality-kit/architecture.mjs";
import { environment, performanceHistory, regressionResults, movementArchive } from "./performance.mjs";
import {comparisonData,revision,legacyCounts} from "./comparison/index.mjs";
import { spawnSync } from "node:child_process";
import { measure, reviewEvidence, structuralEvidence, scorecard } from "./scoring/model.mjs";
import { splitRuns, codeHistory, isProductSuite } from "./scope.mjs";
import { navigation } from "./navigation.mjs";
import { impact, sourceMap } from "./change/impact.mjs";
import { changeReport } from "./change/review.mjs";
import { aspirations } from "./aspirations.mjs";
import { renameSync, mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { collect, fingerprint, suites } from "./collect.mjs";
import { assess, summarize, areas } from "./model.mjs";
import { render } from "./render.mjs";

const mode = process.argv[2] ?? "full";
if (!["full","fast","report","compare","gaps","impact"].includes(mode)) throw Error("Unknown mode "+mode);
const out = "reports/quality";
const read = (path, fallback) => existsSync(path) ? JSON.parse(readFileSync(path,"utf8")) : fallback;
function publish(path,text) {
  const tmp=path+"."+process.pid+".tmp";
  writeFileSync(tmp,text);
  renameSync(tmp,path);
}
const write = (path,value) => publish(path,JSON.stringify(value,null,2)+"\n");
const catalog = read("tools/quality/catalog.json");
for (const item of catalog) if (item.suite && (!suites.includes(item.suite) || isProductSuite(item.suite))) throw Error("Invalid code quality suite "+item.suite);
const archive = read(out+"/history.json",[]);
const history = codeHistory(archive);
const live = ["fast","full"].includes(mode);
let productRun = read(out+"/product.json",null);
let snapshot = read(out+"/latest.json",{runs:{}, mode:"report"});
const initialSignature=fingerprint();
const analysis=architecture();
const map = sourceMap(analysis);
const signature = fingerprint(map);
if(initialSignature!==signature) throw Error("Sources changed during analysis.");
mkdirSync(out,{recursive:true});
if (live) {
  const time = new Date().toISOString();
  const logs = "logs/"+time.replaceAll(":","-");
  mkdirSync(out+"/"+logs,{recursive:true});
  const base=read(out+"/baseline-full.json",null);
  const affected=impact(base,map)?.tests??[];
  printArchitecture(analysis);
  const {code:runs,product} = splitRuns(collect(mode,out+"/"+logs,affected,analysis));
  if (mode==="full") productRun={time,signature,logs,runs:product};
  const commit=process.env.GITHUB_SHA || spawnSync("git",["rev-parse","--verify","HEAD"],{encoding:"utf8"}).stdout?.trim();
  snapshot = { time, logs, mode, signature, commit, runs };
  {
    const m=analysis;
    snapshot.summary={...m.structure.summary,failed:Object.values(runs).filter(r=>r.status==="fail").length};
    snapshot.graph={modules:m.modules,edges:m.edges,issues:m.issues,warnings:m.warnings,layers:[...config.rustLayers,...config.layers]};
    snapshot.structure = m.structure.summary;
    snapshot.measurements = structuralEvidence(m);
    snapshot.modules=m.modules;
    snapshot.edges=m.edges;
    snapshot.issues=m.issues;
    snapshot.warnings=m.warnings;
  }
  if (signature!==fingerprint()) throw Error("Sources changed during run. Discarding results.");
  write(out+"/latest.json",snapshot);
}
snapshot.runs=splitRuns(snapshot.runs??{}).code;
const reviews = read(out+"/reviews.json",{});
const stale = !!snapshot.signature && signature!==snapshot.signature || live && signature!==fingerprint();
if (productRun) {
  const checks=read("tools/quality/product.json");
  const outdated=productRun.signature!==signature || (live && stale);
  const results=assess(checks,productRun.runs,outdated,reviews[productRun.signature],{ui:"Интерфейс"});
  productRun={...productRun,stale:outdated,items:results};
  write(out+"/product.json",productRun);
  if (mode==="full" && (Object.values(productRun.runs).some(r=>r.status==="fail") || results.some(i=>i.status==="fail"))) {
    console.error("Product check failed. See reports/quality/product.json");
    process.exitCode=1;
  }
}
const evidence={...reviews[snapshot.signature]};
delete evidence["REV-01"];
const initial=assess(catalog,snapshot.runs,stale,evidence);
// Older history rows omitted structure. Recover only exact input matches.
const prior = read(out+"/baseline-"+snapshot.mode+".json",null);
for (const row of history) {
  if(row.mode!==snapshot.mode || row.structure) continue;
  const match=[prior,prior?.previous].find(r=>r?.signature===row.signature);
  if(match?.structure) row.structure=match.structure;
  else if(/^logs\/[\w.-]+$/.test(row.logs)){
    const path=out+"/"+row.logs+"/report.txt";
    if(existsSync(path)) row.structure=legacyCounts(readFileSync(path,"utf8"));
  }
}
const change = changeReport({map,signature,snapshot,live,stale,items:initial});
const assessed=assess(catalog,snapshot.runs,stale,{...evidence,...reviewEvidence(change.review.accepted)});
const items=assessed.map(item=>measure(item,snapshot));
const stats = summarize(items,snapshot.runs,stale);
const last = history.filter(r=>r.mode===snapshot.mode && r.time!==snapshot.time).at(-1);
const goals = aspirations(items,last);
const nav=navigation(items,goals);
const scoring=scorecard(items,nav,snapshot);
const refs=revision();
if (live && !stale) {
  history.push({scope:"code",performanceStatus:snapshot.runs.performance?.status,environment:mode==="full" ? environment() : undefined,commit:snapshot.commit,structure:snapshot.structure,
    verifiedCommit:refs.clean ? refs.head : undefined,scoring:{version:scoring.version,scores:scoring.scores},time:snapshot.time,signature,mode,stats,logs:snapshot.logs,
    levels:Object.fromEntries(items.map(i=>[i.id,i.level])),
    states:Object.fromEntries(items.map(i=>[i.id,i.status]))});
  write(out+"/history.json",[...archive,history.at(-1)]);
}
// A plain git commit can follow a successful dirty run without changing inputs.
// Preserve its verified link even after the next edit replaces the latest report.
if(!live && !stale && refs.clean && refs.head){
  const match=history.find(row=>row.time===snapshot.time && row.signature===signature);
  if(match && match.verifiedCommit!==refs.head && !match.verifiedAliases?.includes(refs.head)){
    if(match.verifiedCommit) (match.verifiedAliases??=[]).push(match.verifiedCommit);
    match.verifiedCommit=refs.head;
    write(out+"/history.json",archive);
  }
}
// Keep the original tested HEAD and attach the resulting published commit separately.
const publications=out+"/publications.jsonl";
if(existsSync(publications)){
  for(const line of readFileSync(publications,"utf8").split("\n").filter(Boolean)){
    const entry=JSON.parse(line);
    const match=history.find(h=>h.time===entry.time && h.signature===entry.signature);
    if(match) match.published=entry.commit;
  }
}
const {comparison,baselines}=comparisonData(history,{...snapshot,scoring,stale},refs);
const previous = last?.scoring.version===scoring.version ? last : undefined;
const runs = performanceHistory(history,out);
write(out+"/performance.json",{version:1,runs});
const performance = snapshot.mode==="full" && snapshot.time===runs[0]?.time ? regressionResults(runs) : null;
const data = {...snapshot,focusModule:"game/ships/simulation.rs",archiveMetrics:movementArchive(),product:productRun,performance,navigation:nav,scoring,comparison,baselines,change,goals,stale,items,stats,areas,previous,history:history.slice(-50)};
mkdirSync(out,{recursive:true});
write(out+"/summary.json",data);

publish(out+"/index.html",render(data));
console.log("reports/quality/index.html",stats);
const {quality,coverage,automation,maturity}=scoring.scores.overview;
console.log("Quality",quality?.toFixed(2)??"—","Coverage",coverage.toFixed(2)+"%",
  "Automation",automation.toFixed(2)+"%","Maturity",maturity.toFixed(2));
if(stale) console.warn("Source changed. Rerun npm run quality.");
if(mode==="compare") {
  if (!previous) console.log("No earlier run of this profile.");
  else for(const i of items) if(previous.states[i.id]!==i.status)
    console.log(i.id, previous.states[i.id] ?? "new","→",i.status);
}
if(mode==="gaps") for(const i of items.filter(i=>i.status!=="pass").sort((a,b)=>b.priority-a.priority))
  console.log(i.status,i.id,i.title);
if(live && (stale || stats.errors || stats.failed || items.some(i=>i.status==="unmatched"))) process.exitCode=1;

if (mode==="impact") {
  console.log("Sources",change.signature,"base",change.from??"not captured");
  for(const row of change.diff?.rows??[]) console.log(row.kind,row.file,"→",row.tests.length,"tests");
}
for(const issue of change.review.issues) console.error(issue);
if(change.review.issues.length) process.exitCode=1;
