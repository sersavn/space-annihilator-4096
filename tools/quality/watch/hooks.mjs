import {execFileSync,spawnSync} from "node:child_process";
import {existsSync} from "node:fs";
const current=spawnSync("git",["config","--get","core.hooksPath"],{encoding:"utf8"});
if(current.status===0 && current.stdout.trim()!==".githooks")
  throw Error("An existing core.hooksPath is configured. Chain the project pre-commit hook manually.");
if(current.status!==0 && ["pre-commit","post-commit"].some(name=>existsSync(execFileSync("git",["rev-parse","--git-path","hooks/"+name],{encoding:"utf8"}).trim())))
  throw Error("An existing Git hook is installed. Chain the project hooks manually.");
execFileSync("git",["config","--local","core.hooksPath",".githooks"]);
console.log("Enabled staged quality checks for this clone.");
