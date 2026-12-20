import {spawnSync} from "node:child_process";
import {createInterface} from "node:readline/promises";

function area(path) {
  const [root,folder,feature]=path.split("/");
  if(root==="src") return (feature??folder).split(".")[0];
  if(root==="tools") return folder;
  if(root===".vscode") return "VS Code tasks";
  return root;
}

export function description(files,action="update") {
  const areas=new Map();
  for(const path of files){
    const name=area(path);
    areas.set(name,(areas.get(name)??0)+1);
  }
  const labels=[...areas.keys()].sort((a,b)=>areas.get(b)-areas.get(a));
  const type=files.every(f=>f.endsWith(".md"))?"docs":files.every(f=>f.startsWith("tests/"))?"test":"chore";
  return type+": "+action+" "+labels.slice(0,3).join(", ")+(labels.length>3?" and related files":"");
}


export async function confirm(text,message,dialog) {
  console.log(text);
  if(dialog && (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)){
    const lines=text.split("\n");
    const summary=lines.length>18?lines.slice(0,17).join("\n")+"\n… Полный список в терминале":text;
    const result=spawnSync("zenity",["--entry","--title=Space Annihilator 4096","--width=620",
      "--text="+summary.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;"),
      "--entry-text="+message,"--ok-label=Commit & Push","--cancel-label=Отмена"],{encoding:"utf8"});
    if(result.status===0) return result.stdout.trim();
    if(result.status===1) return null;
  }
  if(!process.stdin.isTTY) throw Error("Нужно интерактивное подтверждение.");
  const input=createInterface({input:process.stdin,output:process.stdout});
  try {
    while(message){
      console.log(message);
      const action=await input.question("[y] Commit & Push  [e] Изменить  [Enter] Отмена > ");
      if(action==="y") return message;
      if(action!=="e") return null;
      message=(await input.question("Сообщение > ")).trim();
    }
  } finally {input.close();}
}
