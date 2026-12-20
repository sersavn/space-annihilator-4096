import {settings,describeSettings} from "./settings.mjs";
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,rmSync,rmdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {head,scopes,validSha} from "./snapshot.mjs";
import {review} from "./runner.mjs";

export function roboRevDirectory(root="reports/quality"){
  const previous=join(root,"auditor"),dir=join(root,"roborev");
  if(!existsSync(dir) && existsSync(previous)) renameSync(previous,dir);
  return dir;
}

export function createRoboRev(dir=roboRevDirectory(),execute=review,current=head){
  const file=join(dir,"history.json"),auto=join(dir,"auto"),manual=join(dir,"manual");
  const history=existsSync(file)?JSON.parse(readFileSync(file,"utf8")):[];
  let mode=existsSync(auto)?"auto":existsSync(manual)?"manual":"off";
  let running=null;
  const queue=()=>existsSync(dir)?readdirSync(dir,{withFileTypes:true})
    .filter(e=>e.isDirectory()&&validSha(e.name)).map(e=>e.name):[];
  function save(){
    writeFileSync(file+".tmp",JSON.stringify(history),{mode:0o600});
    renameSync(file+".tmp",file);
  }
  function setMode(next){
    if(!["auto","off","manual"].includes(next)) throw Error("Invalid mode");
    mkdirSync(dir,{recursive:true});
    for(const path of [auto,manual]) rmSync(path,{force:true});
    if(next!=="auto") for(const sha of queue()) rmdirSync(join(dir,sha));
    if(next!=="off") writeFileSync(join(dir,next),"",{flag:"wx"});
    mode=next;
    if(mode==="off") running?.controller.abort();
  }
  async function start(sha,scope,options,automatic){
    const controller=new AbortController();
    const at=new Date().toISOString();
    const record={sha,scope,at,options};
    running={...record,controller};
    const progress=(done,total)=>Object.assign(running,{done,total});
    try{
      const result=await execute(sha,scope,controller.signal,options,progress,automatic);
      if(!controller.signal.aborted) history.unshift({...record,...result});
    }catch(err){
      if(!controller.signal.aborted){
        // Never persist raw CLI logs, prompts or tool output.
        const error=err.cmd || err.code ? "Проверка не завершена. Проверьте вход Codex, RoboRev и Bubblewrap." : err.message;
        history.unshift({...record,error});
      }
    }finally{
      running=null;
      history.splice(30);
      save();
    }
  }
  function launch(sha,scope,automatic=false){
    if(mode==="off" || running || !scopes.includes(scope) || !validSha(sha)) throw Error("Unavailable");
    start(sha,scope,settings(),automatic).catch(()=>console.error("Could not write RoboRev history"));
  }
  function dispatch(action){
    const mark=/^mark:(\d+):(\d+):(open|confirmed|rejected|fixed|tested|prevented)$/.exec(action);
    if(mark){
      const entry=history.find(r=>Date.parse(r.at)===Number(mark[1]));
      const finding=entry?.findings?.[Number(mark[2])];
      if(!finding) throw Error("Unknown finding");
      finding.status=mark[3];
      save();
    }else if(["off","manual","auto"].includes(action)) setMode(action);
    else if(scopes.includes(action)) launch(current(),action);
    else throw Error("Invalid action");
  }
  function tick(){
    if(mode!=="auto" || running) return;
    const [sha]=queue();
    if(sha && !describeSettings().error){
      launch(sha,"commit",true);
      rmdirSync(join(dir,sha));
    }
  }
  return {dispatch,tick,stop:()=>running?.controller.abort(),status:()=>({
    mode,history,settings:describeSettings(),
    active:running && {...running,controller:undefined},
    queued:queue().length,
  })};
}
