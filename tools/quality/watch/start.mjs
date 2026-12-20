import {createRoboRev} from "../roborev/index.mjs";
import {spawn,spawnSync} from "node:child_process";
import {readFileSync,statSync} from "node:fs";
import {stamps,changes} from "./inputs.mjs";
import {syntaxErrors} from "./syntax.mjs";
import {schedule} from "./plan.mjs";
import {dashboardServer} from "./server.mjs";
import {fingerprint} from "../collect.mjs";

const summary=()=>{
  try{return JSON.parse(readFileSync("reports/quality/summary.json","utf8"));}
  catch{return null;}
};
const version=()=>String(statSync("reports/quality/index.html",{throwIfNoEntry:false})?.mtimeMs??0);
const state={version:version(),message:"Ожидание изменений",changed:0,pending:0,tests:0};
const roboRev=createRoboRev();
const server=dashboardServer(state,roboRev);
let last=stamps(), queue=[], running, generation=0;
const edited=new Set();
const stages={impact:"Анализ изменений",fast:"Быстрая проверка",full:"Полная проверка",report:"Обновление ревью"};

function cancel(){
  if(!running) return;
  try{
    if(process.platform==="win32") running.kill();
    else process.kill(-running.pid,"SIGTERM");
  } catch(error){if(error.code!=="ESRCH") throw error;}
}
function enqueue(files,reviewOnly=false){
  generation++;
  cancel();
  for(const file of files) edited.add(file);
  const errors=syntaxErrors(edited);
  queue=schedule(Date.now(),reviewOnly);
  Object.assign(state,{message:reviewOnly?"Изменилось ревью":"Исходники изменились · предыдущие результаты устарели",
    problem:errors.slice(0,3).join("\n"),changed:edited.size,tests:null,pending:queue.length});
  console.log(state.message,files.length,state.problem);
}
function start(mode){
  const ticket=generation;
  state.message=stages[mode];
  state.pending=queue.length;
  console.log(state.message);
  const child=spawn(process.execPath,["tools/quality/index.mjs",mode],{
    detached:process.platform!=="win32",stdio:["ignore","pipe","pipe"]
  });
  running=child;
  let diagnostic="";
  child.stdout.on("data",bytes=>{
    process.stdout.write(bytes);
    if(ticket===generation && /^(PASS|FAIL) /.test(bytes.toString()))
      state.message=stages[mode]+" · "+bytes.toString().trim().split("\n")[0];
  });
  child.stderr.on("data",bytes=>{
    process.stderr.write(bytes);
    diagnostic=(diagnostic+bytes).slice(-2000);
  });
  child.on("error",err=>{diagnostic=err.message;});
  child.once("close",code=>{
    running=null;
    if(ticket!==generation) return;
    const data=summary();
    state.tests=data?.change?.diff?.tests.length??0;
    state.message=stages[mode]+(code===0?" завершена":" · ошибка");
    if(code!==0) state.problem=diagnostic.slice(-360)||"См. журнал проверок";
    if(mode==="full" && !data?.stale) edited.clear();
  });
}
// Committing an already tested working tree changes the comparison base only.
function currentHead(){
  const git=spawnSync("git",["rev-parse","--verify","HEAD"],{encoding:"utf8"});
  return git.status===0 ? git.stdout.trim() : null;
}
let observedHead=currentHead(), nextProbe=0;
function tick(){
  try{
    roboRev.tick();
    const current=stamps();
    const files=changes(last,current);
    last=current;
    if(files.length) enqueue(files,!running&&!queue.length&&files.every(f=>f.startsWith("reports/quality/")));
    if(!running && !queue.length && Date.now()>=nextProbe){
      nextProbe=Date.now()+4000;
      const head=currentHead();
      if(head!==observedHead){
        observedHead=head;
        start("report");
      }
    }
    if(!running && queue.length && Date.now()>=queue[0].due) start(queue.shift().mode);
    state.version=version();
  }catch(error){state.problem=error.message;}
}
server.listen(Number(process.env.QUALITY_PORT??4186),"127.0.0.1",()=>{
  console.log("Quality dashboard http://127.0.0.1:"+server.address().port);
  const data=summary();
  if(!data || data.mode!=="full" || data.stale || data.signature!==fingerprint() || state.version==="0") enqueue([]);
  else enqueue([],true);
  const timer=setInterval(tick,750);
  function stop(){clearInterval(timer);roboRev.stop();cancel();server.close();}
  process.once("SIGINT",stop);
  process.once("SIGTERM",stop);
});
