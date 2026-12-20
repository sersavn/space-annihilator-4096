const $ = id => document.getElementById(id);
const d = JSON.parse($("data").textContent);
const { items, stats:s, areas, runs, previous } = d;
const esc = v => String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const date = v => new Date(v).toLocaleString("ru-RU");
const {tabs,views}=d.navigation;
const states = {partial:"Частично",pass:"Пройдено",fail:"Ошибка",missing:"Нет проверки",skip:"Пропущено",manual:"Нужно ревью",pending:"Не запускалось",unmatched:"Тест не найден",stale:"Устарело"};
const colors = {partial:"warn",pass:"good",fail:"bad",unmatched:"bad",pending:"neutral",stale:"neutral",manual:"info",skip:"warn",missing:"warn"};
const pill = status => `<span class="pill ${colors[status]}">${states[status]}</span>`;
const priority = i => (["fail","unmatched"].includes(i.status)?100:0)+i.priority;
const gaps = items.filter(i=>i.status!=="pass").sort((a,b)=>priority(b)-priority(a));
const table = (heads,body) => `<div class="scroll"><table><thead><tr>${heads.map(h=>"<th>"+h+"</th>").join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
const log = id => runs[id] ? `<a href="${esc(d.logs)}/${id}.txt">${esc(runs[id].command)} ↗</a>` : "—";
const status = value => d.stale?"stale":value;
function overview(){
  return `${metricHeader("overview")}${engineSummary()}${scoreMatrix()}${recommendations()}${maturityView()}
    <section><div class="row"><h2>Последний запуск · ${d.stale?"устарел":s.green+" / "+s.tests+" тестов"}</h2><a href="#history">История →</a></div>
    ${table(["Команда","Тесты","Время","Результат"],Object.entries(runs).map(([id,r])=>`<tr><td>${log(id)}</td><td>${r.tests.length||"—"}</td><td>${(r.ms/1000).toFixed(1)} с</td><td>${pill(status(r.status))}</td></tr>`).join(""))}</section>`;
}
function historyPage(){
  return scoreHistory("overview")+`<section><h2>Последние 50 запусков</h2><p>Быстрые и полные проверки имеют разный охват. Изменения сравниваются внутри одного профиля.</p>
    ${previous ? "<p>Предыдущий запуск · "+date(previous.time)+" · Подтверждено "+previous.stats.passed+" → "+s.passed+"</p>" : ""}
    ${table(["Дата","Профиль","Версия","Требования","Тесты","Ошибки команд"],d.history.slice().reverse().map(h=>`<tr><td>${date(h.time)}</td><td>${esc(h.mode)}</td><td><code>${esc(h.signature)}</code><small>${esc(h.published?"↑ "+h.published.slice(0,8):h.verifiedCommit?.slice(0,8)??"Рабочая копия")}</small></td><td>${h.stats.passed} / ${h.stats.total}</td><td>${h.stats.green} / ${h.stats.tests}</td><td>${h.stats.errors}</td></tr>`).join(""))}</section>`;
}
function context(id) {
  if(id==="architecture") return engineArchitecture();
  if(id==="dependencies") return dependencyGraph();
  if(id==="manual") return reviewView();
  if(id==="rules") return maturityView()+scoreDetail("overview");
  if(id==="gaps") return "<p>Неоценённые, частично выполненные и проваленные требования. Сначала ошибки, затем приоритет от 10 до 1.</p>";
  return mechanismContext(id);
}
function details(id){
  if(id==="manual"){ $("content").innerHTML=scoreDetail(id)+context(id)+scoreHistory(id); return; }
  const list = id==="gaps"?gaps:items.filter(i=>views[id].includes(i.id));
  const summary = id==="performance" ? regressionSummary() : "";
  $("content").innerHTML=summary+scoreDetail(id)+context(id)+`<section><div class="row"><h2>Требования · ${list.length}</h2><a href="${d.portable?'catalog.json':'../../tools/quality/catalog.json'}">Каталог ↗</a></div>
    <div class="filters"><input type="search" id="query" placeholder="Поиск по названию, коду или тесту" aria-label="Поиск"><select id="filter" aria-label="Статус"><option value="">Все статусы</option>${[...new Set(list.map(i=>i.status))].map(k=>`<option value="${k}">${states[k]}</option>`).join("")}</select></div>
    <div id="rows"></div></section><div id="cases"></div>`+(d.scoring.scores[id]?scoreHistory(id):"");
  const tests=Object.entries(runs).flatMap(([suite,r])=>r.tests.map(t=>({...t,suite})));
  if(id==="testing") for (const state of new Set(tests.map(t=>status(t.status)))) {
    if (![...$("filter").options].some(o=>o.value===state)) $("filter").add(new Option(states[state],state));
  }
  const draw=()=>{
    const q=$("query").value.toLowerCase(), f=$("filter").value;
    const filtered=list.filter(i=>(!f||i.status===f) && [i.id,i.title,i.test,i.next,i.manual].join(" ").toLowerCase().includes(q));
    $("rows").innerHTML=table(["Код","Требование","Приоритет",id==="rules"?"Сейчас → цель":"Уровень","Проверка","Статус"],filtered.map(i=>
      `<tr><td><code>${esc(i.id)}</code></td><td class="desc">${esc(i.title)}<small>${esc(i.test||i.next||i.manual||"")}</small><small>${esc(i.review?.evidence||"")}</small></td><td>${i.priority}/10</td><td>${i.level}${id==="rules"?" → "+d.goals.rules.find(r=>r.id===i.id).target:"/5"}</td><td>${log(i.suite)}</td><td>${pill(i.status)}</td></tr>`).join(""))+(filtered.length?"":"<p>Нет совпадений</p>");
    if(id==="testing") {
      const found=tests.filter(t=>(!f||status(t.status)===f) && t.name.toLowerCase().includes(q));
      $("cases").innerHTML=`<section style="margin-top:16px"><h2>Тесты · ${found.length}</h2>${table(["Набор","Сценарий","Статус"],found.map(t=>`<tr><td>${esc(t.suite)}</td><td class="desc">${esc(t.name)}</td><td>${pill(status(t.status))}</td></tr>`).join(""))}</section>`;
    }
  };
  $("query").oninput=$("filter").onchange=draw;
  draw();
}
let focusLevel;
$("content").addEventListener("click",event=>{
  const link=event.target.closest("[data-focus-level]");
  if(link) focusLevel=Number(link.dataset.focusLevel);
});
function drawPage(){
  const key=location.hash.slice(1);
  const group=d.navigation.groups.find((_,n)=>key==="group"+n);
  const id=(group || Object.hasOwn(tabs,key))?key:"overview";
  $("title").textContent=id==="overview"?"Обзор проекта":group?.name??tabs[id];
  drawNavigation(id);
  if(drawComparison(id)){
    $("content").innerHTML="<p>Сравнение двух замеров. Выберите «Текущий замер», чтобы вернуться к отчёту.</p>";
    return;
  }
  if(group) $("content").innerHTML=scoreDetail(id)+scoreHistory(id);
  else if(id==="overview"||id==="history") $("content").innerHTML=id==="overview"?overview():historyPage();
  else if(id==="changes") $("content").innerHTML=changeView();
  else if(id==="aspirations") { showAspirations(focusLevel); focusLevel=undefined; }
  else if(id==="product") $("content").innerHTML=productPage();
  else {details(id);bindGraph();}
}
$("run").textContent=d.time?(d.mode==="full"?"Полный":"Быстрый")+" · "+date(d.time)+" · "+d.signature+(d.baselines.head?" · HEAD "+d.baselines.head.slice(0,8):""):"Нет запусков";
$("notice").textContent=d.stale?"Код изменился. Запустите npm run quality для актуальной проверки.":s.errors?"Ошибки команд · "+s.errors+" — откройте журнал запуска.":d.mode==="fast"?"Быстрый профиль. Часть проверок пропущена.":"";
setupComparison();
window.addEventListener("hashchange",drawPage);
drawPage();
