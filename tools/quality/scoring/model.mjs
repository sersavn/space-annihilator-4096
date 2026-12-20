import { createHash } from "node:crypto";

export function structuralEvidence({rows,structure}) {
  const metrics = ["fileLines","functionLines","dependencies"];
  return Object.fromEntries(metrics.map(metric=>{
    const issues=structure.issues.filter(i=>i.metric===metric);
    const total=rows.length;
    const within=total-new Set(issues.map(i=>i.file)).size;
    return [metric,{total,within,limit:structure.limits[metric][0],issues}];
  }));
}

// One verdict per signature. A rejection takes precedence over approvals.
export function reviewEvidence(accepted) {
  const entry=accepted.find(r=>r.verdict==="reject") ?? accepted[0];
  if (!entry) return {};
  return {"REV-01":{status:entry.verdict==="reject"?"fail":"pass",
    source:entry.source??"expert", score:entry.score, evidence:entry.reviewer+" · "+entry.evidence}};
}

export function measure(item, snapshot) {
  const row={...item,source:"unknown",score:null};
  if (!Number.isFinite(item.weight) || item.weight<=0) throw Error("Invalid weight "+item.id);
  if (!["pass","fail"].includes(item.status)) return row;
  if (item.metric) {
    const observation=snapshot.measurements?.[item.metric];
    if (item.status!=="pass" || !observation?.total) return {...row,status:"pending"};
    const score=10*observation.within/observation.total;
    return {...row,score,source:"auto",status:score===10?"pass":"partial"};
  }
  const review=item.manual?item.review:null;
  const source=review ? review.source??"expert" : "auto";
  const score=review?.score??(item.status==="pass"?10:0);
  if ((review && !["expert","llm"].includes(source)) || !Number.isFinite(score) || score<0 || score>10)
    throw Error("Invalid review source or score "+item.id);
  return {...row,source,score};
}

export function aggregate(rows) {
  let total=0, points=0, maturity=0, assessed=0;
  const sources={auto:0,llm:0,expert:0,unknown:0};
  for (const {weight,level,score,source} of rows) {
    total+=weight;
    maturity+=weight*level*2;
    sources[source]+=weight;
    if (score!==null) {
      assessed+=weight;
      points+=weight*score;
    }
  }
  const share=n=>total?100*n/total:null;
  return {total,assessed,points,count:rows.length,quality:assessed?points/assessed:null,
    coverage:share(assessed),automation:share(sources.auto),maturity:total?maturity/total:null,
    low:total?points/total:null,high:total?(points+10*sources.unknown)/total:null,
    sources:Object.fromEntries(Object.entries(sources).map(([key,n])=>[key,share(n)]))};
}

export function scorecard(items,nav,snapshot) {
  const scopes={overview:items.map(i=>i.id)};
  nav.groups.forEach(({tabs},n)=>{
    const ids=Object.keys(tabs);
    for (const id of ids) scopes[id]=nav.views[id];
    scopes["group"+n]=[...new Set(ids.flatMap(id=>scopes[id]))];
  });
  const scores={};
  for (const [key,ids] of Object.entries(scopes))
    scores[key]=aggregate(items.filter(i=>ids.includes(i.id)));
  const rules=items.map(({id,weight,suite,test,metric,title})=>[id,title,weight,suite,test,metric,snapshot.measurements?.[metric]?.limit]);
  const version=createHash("sha256").update(JSON.stringify([1,rules,scopes])).digest("hex").slice(0,12);
  return {version,scores,scopes};
}
