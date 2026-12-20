import {readFileSync} from "node:fs";
import {cpus,availableParallelism} from "node:os";
export const environment=()=>[process.platform,process.arch,cpus()[0]?.model,availableParallelism()].join(" · ");
export function worldMeasurements(log){
  return [...log.matchAll(/^world3d (\d+) ([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+) (\d+)$/gm)].map(match=>{
    const [ships,median,p95,p99,bytes]=match.slice(1).map(Number);
    return {ships,median,p95,p99,bytes};
  });
}
export function performanceHistory(history,root){
  return history.filter(h=>h.mode==="full").slice(-30).reverse().map(h=>{
    const row={time:h.time,signature:h.signature,environment:h.environment,items:[]};
    if(!/^logs\/[\w.-]+$/.test(h.logs))return row;
    let log;
    try{log=readFileSync(root+"/"+h.logs+"/performance.txt","utf8");}
    catch(error){if(error.code==="ENOENT")return row;throw error;}
    const m=log.match(/^movement (\d+) ([\d.]+) ([\d.]+) ([\d.]+) (\d+)$/m);
    if(m){
      const [threads,median,p95,max,over]=m.slice(1).map(Number);
      const helm=[...log.matchAll(/^helm (manual|pilot) ([\d.]+) ([\d.]+)$/gm)].map(([,mode,median,p95])=>
        ({mode,medianNs:Number(median),p95Ns:Number(p95)}));
      let deck=[],wasm=[];
      try{
        const profile=readFileSync(root+"/"+h.logs+"/finchInterior.txt","utf8");
        wasm=worldMeasurements(profile);
        deck=[...profile.matchAll(/^deck (\S+) ([\d.]+) ([\d.]+)$/gm)].map(([,name,m,p])=>({name,median:Number(m),p95:Number(p)}));
      }catch(error){if(error.code!=="ENOENT")throw error;}
      row.items.push({deck,worlds:{native:worldMeasurements(log),wasm},scenario:"movement",threads,median,p95,max,over,helm,status:h.performanceStatus});
    }
    return row;
  });
}
export function regressionResults([current,...history]){
  const item=current.items[0];
  if(!item)return {items:[]};
  const previous=history.find(h=>h.environment===current.environment && h.items[0]?.threads===item.threads &&
    h.signature!==current.signature && h.items[0].status==="pass");
  const before=previous?.items[0].median;
  return {items:[{...item,before,slower:before!=null && item.median>1.2*before && item.median-before>1}]};
}

// Historical logs come from manual runs. Keep them outside the scored series.
export function movementArchive(){
  const rows=[];
  for(const platform of ["desktop","webgpu"]){
    let log;
    try{log=readFileSync("reports/movement/"+platform+".txt","utf8");}
    catch(error){if(error.code==="ENOENT")continue;throw error;}
    const values=pattern=>[...log.matchAll(pattern)].map(m=>Number(m[1]));
    const fps=values(/4096 ships\s+\|\s+([\d.]+) FPS/g);
    if(!fps.length)continue;
    const gpu=values(/^GPU (\d+)%/gm).slice(1);
    const range=a=>a.length ? Math.min(...a)+"–"+Math.max(...a) : null;
    const [,cpu,rss]=log.match(/cpu=(\d+)% peak_rss=(\d+) KiB/)??[];
    rows.push({platform,fps:range(fps),gpu:range(gpu),cpu,rss});
  }
  return rows;
}
