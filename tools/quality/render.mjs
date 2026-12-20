import {readFileSync} from "node:fs";
const read=file=>readFileSync(new URL(file,import.meta.url),"utf8");
const escape=text=>text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");

export function render(data){
  const portable=data.portable;
  const styles=["change/style","style","aspirations","navigation","scoring/style","comparison/style"];
  const scripts=["change/view","aspirations","navigation","scoring/view","comparison/view","graph",
    portable?"portable/view":"engine","dashboard"];
  if(!portable){
    styles.push("roborev/style");
    scripts.push("roborev/view");
  }
  const assets={
    project:portable?escape(data.project):"SPACE ANNIHILATOR 4096",
    command:portable?"quality-dashboard "+data.profile:"npm run quality",
    review:portable?"":read("roborev/panel.html"),
    links:portable?'<a href="catalog.json">Критерии ↗</a>':'<a href="#product">Геймплей</a><a href="../../QUALITY.md">Методика ↗</a>',
    css:styles.map(file=>read(file+".css")).join("\n"),
    js:scripts.map(file=>read(file+".js")).join("\n;"),
    data:JSON.stringify(data).replaceAll("<","\\u003c")
  };
  return read("template.html").replace(/@@(\w+)@@/g,(_,id)=>assets[id]);
}
