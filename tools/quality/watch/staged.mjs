import {mkdtempSync,rmSync,symlinkSync} from "node:fs";
import {join,resolve} from "node:path";
import {homedir} from "node:os";
import {execFileSync,spawnSync} from "node:child_process";

// Test the index, including partial commits, without changing the live workspace.
const dir=mkdtempSync(join(homedir(),"space-quality-"));
try{
  execFileSync("git",["checkout-index","--all","--prefix="+dir+"/"]);
  symlinkSync(resolve("node_modules"),join(dir,"node_modules"),"junction");
  const env={...process.env};
  for(const key of Object.keys(env)) if(key.startsWith("GIT_")) delete env[key];
  const result=spawnSync(process.platform==="win32"?"npm.cmd":"npm",["run","quality:fast"],{
    cwd:dir,env,stdio:"inherit",shell:process.platform==="win32"
  });
  if(result.error) throw result.error;
  process.exitCode=result.status??1;
}finally{
  rmSync(dir,{recursive:true,force:true});
}
