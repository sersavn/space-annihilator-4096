import {execFileSync} from "node:child_process";
import {mkdirSync,writeFileSync,rmSync} from "node:fs";
import {join,dirname} from "node:path";

export const scopes=["commit","recent","codebase"];
const git=(args,cwd)=>execFileSync("/usr/bin/git",args,{
  cwd,encoding:"utf8",maxBuffer:12*1024*1024,
  env:{PATH:"/usr/bin:/bin",HOME:"/nonexistent",GIT_CONFIG_NOSYSTEM:"1",GIT_NO_REPLACE_OBJECTS:"1"},
});
export const head=()=>git(["rev-parse","--verify","HEAD"]).trim();
export const validSha=sha=>typeof sha==="string" && /^[a-f0-9]{40}$/.test(sha);

export function allowed(path){
  if(!/^[a-zA-Z0-9_][\w./ -]*$/.test(path) || path.split("/").some(s=>!s || s.startsWith("."))) return false;
  return /^(ARCHITECTURE|QUALITY|GAME-REQUIREMENTS|MOVEMENT|STACK|README|AGENTS)\.md$/.test(path) ||
    /^(src|tools|web|quality-kit|reference|ship-design|examples)\/.+\.(js|mjs|ts|css|rs|wgsl|html)$/.test(path) ||
    /^(Cargo\.toml|quality\.json|config\/(match|client)\.toml)$/.test(path);
}

function files(ref,root){
  const entries=new Map();
  if(!ref) return entries;
  for(const line of git(["ls-tree","-rlz",ref],root).split("\0")){
    const parts=/^100(644|755) blob ([a-f0-9]{40}) +([0-9]+)\t(.+)$/.exec(line);
    if(parts && allowed(parts[4])) entries.set(parts[4],{id:parts[2],size:Number(parts[3])});
  }
  return entries;
}

export function plan(sha,scope,root=process.cwd()){
  if(!validSha(sha)||!scopes.includes(scope)) throw Error("Invalid review request");
  const depth=scope==="recent"?5:1;
  const parent=scope==="codebase"?null:git(["rev-list","--first-parent","--max-count="+(depth+1),sha],root).trim().split("\n")[depth];
  const before=files(parent,root),after=files(sha,root);
  const paths=[...new Set([...before.keys(),...after.keys()])].sort()
    .filter(p=>before.get(p)?.id!==after.get(p)?.id);
  if(!paths.length) throw Error("Нет подходящих файлов для проверки");
  const batches=[];
  let size=0,batch;
  for(const path of paths){
    const bytes=(before.get(path)?.size??0)+(after.get(path)?.size??0)+512;
    if(!batch || size+bytes>54000 || batch.paths.length>=100){
      batch={sha,scope,root,before,after,paths:[]};
      batches.push(batch);
      size=0;
    }
    batch.paths.push(path);
    size+=bytes;
  }
  return batches;
}

// Build a fresh, local two-tree history. Never clone .git, follow symlinks,
// inherit hooks, or expose remotes, untracked files or working-tree settings.
export function snapshot(dir,{sha,scope,root,before,after,paths}){
  const repo=join(dir,"repo");
  git(["init","-q","--template=",repo],root);
  let bytes=0;
  for(const tree of [before,after]){
    for(const p of paths){
      const dest=join(repo,p);
      if(!tree.has(p)) {rmSync(dest,{force:true});continue;}
      const body=git(["cat-file","blob",tree.get(p).id],root);
      bytes+=Buffer.byteLength(body);
      if(bytes>1024*1024 || body.includes("\0")) throw Error("Снимок превышает 1 МБ или содержит двоичные данные");
      mkdirSync(dirname(dest),{recursive:true});
      writeFileSync(dest,body);
    }
    git(["add","-A"],repo);
    git(["-c","user.name=Review","-c","user.email=review@example.invalid","commit","--allow-empty","-qm",
      tree===before?"Base":"Audit "+scope+" "+sha],repo);
  }
  const diff=git(["diff","HEAD^","HEAD"],repo);
  if(Buffer.byteLength(diff)>64000) throw Error("Изменения превышают 64 КБ. Разделите аудит.");
  return {repo,paths};
}
