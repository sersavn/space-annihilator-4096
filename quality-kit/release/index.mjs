import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {prepare,checkRemote,publish} from "./publish.mjs";
import {description,confirm} from "./confirm.mjs";

async function main() {
  process.chdir(fileURLToPath(new URL("../../",import.meta.url)));
  const {origin}=JSON.parse(readFileSync("release.json","utf8"));
  const plan=prepare(origin);
  execFileSync(process.execPath, ["quality-kit/run.mjs"], {stdio:"inherit"});
  execFileSync("npm", ["run","check:ships"], {stdio:"inherit"});
  const {summary}=JSON.parse(readFileSync("reports/quality/latest.json","utf8"));
  const text=[
    origin+" → main",
    "Проверки пройдены · сигналов размера "+summary.warnings,
    "Изменения относительно "+plan.head.slice(0,8)+" · файлов "+plan.files.length,
    ...plan.files,
  ].join("\n");
  const message=description(plan.files,plan.action);
  if(process.argv.includes("--preview")) return console.log(text+"\n"+message);
  checkRemote(plan);
  const approved=await confirm(text,message,process.argv.includes("--dialog"));
  if(!approved) return console.log("Публикация отменена.");
  console.log("Опубликовано",publish(plan,approved));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
