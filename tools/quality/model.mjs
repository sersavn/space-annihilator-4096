export const areas = {
  contracts:"Контракты", architecture:"Архитектура", determinism:"Детерминизм", state:"Состояние",
  testing:"Тесты", performance:"Регрессии производительности", static:"Статический анализ", manual:"Ревью",
};

export function readTap(log) {
  const tests = [];
  for (const match of log.matchAll(/^(not ok|ok) \d+ - (.+)$/gm)) {
    const [, label, title] = match;
    const name = title.split(/ # (?:SKIP|TODO)\b/i)[0];
    tests.push({name, status:name !== title ? "skip" : label === "ok" ? "pass" : "fail"});
  }
  return tests;
}

export function assess(catalog, runs, stale = false, reviews = {}, allowedAreas = areas) {
  const ids = new Set();
  return catalog.map(item => {
    if (!/^[A-Z]+-\d+$/.test(item.id) || ids.has(item.id) || !Object.hasOwn(allowedAreas,item.area) || !item.title ||
        !Number.isInteger(item.level) || item.level < 0 || item.level > 5 ||
        !(item.priority > 0 && item.priority <= 10) || [item.suite,item.manual,item.next].filter(Boolean).length!==1)
      throw Error("Invalid quality requirement " + item.id);
    ids.add(item.id);
    const run = runs[item.suite];
    const review = reviews[item.id];
    let status = "missing";
    if (item.manual) status = review?.evidence?.trim() && ["pass","fail"].includes(review.status) ? review.status : "manual";
    if (item.suite) {
      status = run?.status ?? "pending";
      if (run && item.test) {
        const matches = run.tests.filter(t=>t.name === item.test);
        status = matches.length === 1 ? matches[0].status : "unmatched";
        if (status==="pass" && run.status==="fail" && run.tests.every(t=>t.status==="pass")) status="fail";
      }
    }
    if (stale && ["pass","fail"].includes(status)) status = "stale";
    return {...item,status,review};
  });
}

export function summarize(items, runs, stale = false) {
  const by = key => items.filter(i=>i.status===key).length;
  const passed = by("pass"), failed = by("fail");
  const linked = items.filter(i=>i.suite && i.status!=="unmatched").length;
  const manual = items.filter(i=>i.manual).length;
  const tests = Object.values(runs).flatMap(r=>r.tests ?? []);
  return { total:items.length, linked, covered:linked+manual, passed, failed,
    gaps:items.length-passed, tests:tests.length, green:stale ? 0 : tests.filter(t=>t.status==="pass").length,
    errors:Object.values(runs).filter(r=>r.status==="fail").length };
}
