import {spawnSync} from "node:child_process";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";

process.chdir(fileURLToPath(new URL("../../",import.meta.url)));
const report=fileURLToPath(new URL("../../reports/quality/index.html",import.meta.url));
const run=spawnSync(process.execPath,["quality-kit/run.mjs"],{stdio:"inherit"});
console.log(report);
if(!existsSync(report) || run.error || run.signal) throw Error("Не удалось собрать отчёт");
const open=spawnSync(process.platform==="darwin"?"open":"xdg-open",[report],{stdio:"inherit"});
if(open.status!==0) console.error("Откройте отчёт вручную",report);
process.exitCode=run.status || open.status || (open.error ? 1 : 0);
