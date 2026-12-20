import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import {execute} from "../execute.mjs";
import {architecture,config} from "../../../quality-kit/architecture.mjs";
import {sourceMap} from "./impact.mjs";
import {testHash as lookup} from "./review.mjs";

import { fingerprint,readRust } from "../collect.mjs";
import { readTap } from "../model.mjs";

const folder="reports/quality/regressions";
const [id,file,name]=process.argv.slice(2);
if (!/^[a-z0-9][a-z0-9_-]{0,60}$/.test(id??"") ||
    !/^((reference|quality-kit)\/[\w-]+\.test\.mjs|(?:(?:engine|game|presentation)\/)?src\/\w+\.rs)$/.test(file??"") || !name)
  throw Error('Usage: npm run quality:regression -- bug-id reference/decisions.test.mjs "exact test title"');
const target=folder+"/"+id+".json";
const before=existsSync(target)?JSON.parse(readFileSync(target,"utf8")):null;
const map=sourceMap(architecture());
const signature=fingerprint(map);
const testHash=lookup(map,file,name);
const suite=file.endsWith(".rs")?"rust":config.checks.find(c=>c.command.includes(file))?.id;
if(!suite || !testHash) throw Error("Provide a unique test in a tracked test module");
if(before && (before.file!==file || before.name!==name || before.testHash!==testHash || before.green))
  throw Error("Use the same test and file for both runs. Use a new ID for a different case.");
mkdirSync(folder,{recursive:true});
const command=suite==="rust"?["cargo","test","--workspace","--locked","--lib",name,"--","--exact"]:["node","--test-reporter=tap",file];
const result=execute(command,folder+"/"+id+"-probe.txt",600000);
const tests=(suite==="rust"?readRust:readTap)(result.output);
const matches=tests.filter(t=>t.name===name);
if(matches.length!==1 || !["pass","fail"].includes(matches[0].status))
  throw Error("No unique executed test with that title. File errors and skips cannot prove reproduction.\n"+result.output.slice(-800));
if(fingerprint()!==signature) throw Error("Sources changed during execution");
const red=matches[0].status==="fail";
if(!before && !red) throw Error("First reproduce the failure with this test.");
if(before && (red || !result.ok || signature===before.red.signature))
  throw Error("Expected a passing file on changed sources. Reproduction retained.");
mkdirSync(folder,{recursive:true});
const stage=before?"green":"red";
const log=id+"-"+stage+".txt";
writeFileSync(folder+"/"+log,result.output);
const entry=before??{id,file,name,testHash,suite};
entry[stage]={signature,log,time:new Date().toISOString()};
writeFileSync(target,JSON.stringify(entry,null,2)+"\n");
console.log(stage,id,signature,name);
