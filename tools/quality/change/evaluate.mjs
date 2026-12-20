export function evaluateReview(input, signature, items, cases) {
  const repeat = new Map();
  const issues = [];
  const accepted = [];
  for (const review of input.reviews??[]) {
    const {author, reviewer, lens, evidence, verdict, findings} = review;
    if (!author?.trim() || !reviewer?.trim() || author.trim()===reviewer.trim() ||
        !["architecture","correctness","simplicity","performance"].includes(lens) ||
        !evidence?.trim() || !["approve","reject"].includes(verdict) || !review.signature)
      throw Error("Review requires a distinct reviewer, version, lens, verdict and evidence");
    if (review.signature===signature) accepted.push(review);
    for (const f of findings) {
      if (!f.key?.trim() || !f.detail?.trim()) throw Error("Missing finding key or detail");
      if (!repeat.has(f.key)) repeat.set(f.key,{key:f.key,detail:f.detail,versions:new Set()});
      repeat.get(f.key).versions.add(review.signature);
    }
  }
  const recurring=[];
  for (const f of repeat.values()) {
    if (f.versions.size<2) continue;
    const rule=input.promotions?.[f.key];
    const item=items.find(i=>i.id===rule);
    if (rule && !item) throw Error("Unknown catalog ID "+rule);
    recurring.push({key:f.key,detail:f.detail,count:f.versions.size,rule,
      protected:!!item?.suite && !!item.test && item.level>=2 && item.status==="pass"});
  }
  if (accepted.some(r=>r.verdict==="reject")) issues.push("Ревьюер отклонил изменение");
  const change=input.changes?.[signature];
  if (change?.requireReview && !accepted.length) issues.push("Нет независимого ревью для этой версии");
  for (const id of change?.regressions??[]) {
    if (!cases.some(c=>c.id===id && c.verified)) issues.push("Нет подтверждения регрессии "+id);
  }
  if (change?.kind==="bug" && !change.regressions?.length && !change.exception?.trim())
    issues.push("Для исправления нужен тест до и после или обоснование исключения");
  return {accepted,recurring,issues,change};
}
