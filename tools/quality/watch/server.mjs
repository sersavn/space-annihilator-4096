import {createServer} from "node:http";
import {readFile,realpath} from "node:fs/promises";
import {resolve,extname} from "node:path";

const allowed=/^(?:MOVEMENT\.md|GAME-REQUIREMENTS\.md|reports\/movement\/(?:desktop|webgpu)\.txt|reports\/gameplay-audit\.md|reports\/quality\/(?:index\.html|(?:summary|performance|product)\.json|review-request\.json|logs\/[\w.-]+\/[\w-]+\.txt|regressions\/[\w-]+\.txt)|QUALITY\.md|tools\/quality\/catalog\.json)$/;
const types={".html":"text/html",".json":"application/json",".md":"text/plain",".txt":"text/plain"};

export function dashboardServer(status,roboRev) {
  const server=createServer(async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    const host="127.0.0.1:"+server.address().port;
    res.setHeader("X-Frame-Options","DENY");
    if(req.headers.host!==host) return res.writeHead(403).end();
    if(roboRev && req.url==="/roborev"){
      if(req.method==="POST"){
        if(req.headers.origin!=="http://"+host || !req.headers["x-roborev-action"])
          return res.writeHead(403).end();
        try{roboRev.dispatch(req.headers["x-roborev-action"]);}
        catch{return res.writeHead(409).end();}
      }else if(req.method!=="GET") return res.writeHead(405).end();
      return res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(roboRev.status()));
    }
    if(req.method!=="GET") return res.writeHead(403).end();
    const path=req.url.slice(1).split("?")[0];
    if(!path) return res.writeHead(302,{Location:"/reports/quality/index.html"}).end();
    if(path==="status") return res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(status));
    if(!allowed.test(path)) return res.writeHead(404).end();
    try {
      if(await realpath(path)!==resolve(path)) return res.writeHead(404).end();
      let body=await readFile(path);
      if(path==="reports/quality/index.html") body=await inject(body,status.version);
      res.writeHead(200,{"Content-Type":types[extname(path)]+"; charset=utf-8"}).end(body);
    } catch {
      if(path!=="reports/quality/index.html") return res.writeHead(404).end();
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(
        '<meta http-equiv="refresh" content="3"><p>Подготовка отчёта…</p>');
    }
  });
  return server;
}

async function inject(body,version){
  const client=await readFile(new URL("client.js",import.meta.url),"utf8");
  return body.toString()+'<script data-version="'+version+'">'+client+'</script>';
}
