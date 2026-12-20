import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {homedir,tmpdir} from "node:os";
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {snapshot,plan} from "./snapshot.mjs";

import {config,settings} from "./settings.mjs";
import {runBatches} from "./batches.mjs";

const run=promisify(execFile);

export function isolation(repo,configFile,home=homedir()){
  const bin=name=>realpathSync(join(home,".local/bin",name));
  return ["--die-with-parent","--new-session","--unshare-pid","--unshare-ipc","--unshare-uts",
    "--ro-bind","/usr","/usr","--symlink","usr/bin","/bin","--symlink","usr/lib","/lib",
    "--symlink","usr/lib64","/lib64","--dev","/dev","--proc","/proc","--tmpfs","/tmp",
    "--tmpfs","/home","--dir","/home/reviewer","--ro-bind","/etc/ssl","/etc/ssl",
    "--ro-bind","/etc/resolv.conf","/etc/resolv.conf","--ro-bind","/etc/hosts","/etc/hosts",
    "--ro-bind",bin("roborev"),"/tools/roborev","--ro-bind",bin("codex"),"/tools/codex",
    "--ro-bind",join(home,".codex/auth.json"),"/home/reviewer/.codex/auth.json",
    "--ro-bind",configFile,"/home/reviewer/.roborev/config.toml",
    "--ro-bind",repo,"/review","--chdir","/review","--"];
}

export function parseReview(output){
  let result,usage;
  for(const line of output.split("\n")){
    let event;
    try { event=JSON.parse(line); } catch { continue; }
    if(event.type==="turn.completed") usage=event.usage;
    const item=event.item;
    if(event.type==="item.completed" && item?.type==="agent_message"){
      try { result=JSON.parse(item.text); } catch { result=null; }
    }
  }
  if(!result || !Array.isArray(result.findings) || typeof result.summary!=="string" ||
    !["pass","fail"].includes(result.verdict)) throw Error("Нет структурированного ответа RoboRev");
  return {summary:result.summary,verdict:result.verdict,findings:result.findings.map(f=>({
    severity:f.severity,file:f.file,line:f.start_line,problem:f.problem,fix:f.fix,
  })),tokens:(usage?.input_tokens??0)+(usage?.output_tokens??0)};
}

export async function review(sha,scope,signal,options=settings(),progress,automatic=false){
  const batches=plan(sha,scope);
  if(automatic && batches.length>1){
    const paths=batches.flatMap(batch=>batch.paths);
    if(paths.length>100) throw Error("Большой коммит. Запустите проверку вручную.");
    return runPart({...batches[0],paths},signal,options);
  }
  return runBatches(batches,options.parallelAgents,signal,
    (batch,cancel)=>runPart(batch,cancel,options),progress);
}

async function runPart(batch,signal,options){
  const dir=mkdtempSync(join(tmpdir(),"sa-review-"));
  try{
    const {repo,paths}=snapshot(dir,batch);
    const file=join(dir,"config.toml");
    writeFileSync(file,config);
    const args=isolation(repo,file);
    const opts={env:{HOME:"/home/reviewer",PATH:"/tools:/usr/bin:/bin"},cwd:dir,
      signal,timeout:options.timeoutSeconds*1000,maxBuffer:2*1024*1024};
    const command=["/tools/roborev","review","--local","--agent","codex","--model",options.model,"--reasoning",options.reasoning];
    const {stdout,stderr}=await run("/usr/bin/bwrap",[...args,...command],opts);
    return {...parseReview(stdout+"\n"+stderr),paths};
  }finally{rmSync(dir,{recursive:true,force:true});}
}
