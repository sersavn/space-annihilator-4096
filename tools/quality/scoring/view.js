const metricLabels={quality:"Качество",coverage:"Полнота оценки",automation:"Автоматизация",maturity:"Зрелость"};
const sourceLabels={auto:"Автоматически",llm:"LLM",expert:"Эксперт",unknown:"Нет оценки"};
const decimal=value=>value.toLocaleString("ru-RU",{minimumFractionDigits:1,maximumFractionDigits:2});
const valueText=(key,v)=>v==null?"—":decimal(v)+(["quality","maturity"].includes(key)?" / 10":"%");
function deltaText(id,key,value){
  const before=d.comparison?.[id]?.[key];
  if(before==null || value==null || d.stale) return "";
  const diff=value-before;
  if(Math.abs(diff)<0.005) return '<small>Без изменений</small>';
  return `<small class="${diff>0?"up":"down"}">${diff>0?"↑":"↓"} ${decimal(Math.abs(diff))}${["quality","maturity"].includes(key)?"":" п. п."}</small>`;
}
function metricHeader(id){
  const v=d.scoring.scores[id];
  const notes={quality:"По оценённым критериям",coverage:"Доля проверенного веса",automation:"Вес локальных проверок",maturity:"Средний уровень × 2"};
  const cards=Object.entries(metricLabels).map(([key,label])=>`<div class="card">
    <div class="row">${label}${deltaText(id,key,v[key])}</div><b>${valueText(key,v[key])}</b><small>${notes[key]}</small></div>`).join("");
  const sources=Object.entries(v.sources);
  return `<div class="scorecards cards">${cards}</div>
  <section class="evidence"><div class="row"><h2>Источники оценки</h2>${id==="overview"?'<a href="#rules">Веса и вклад всех критериев →</a>':""}
    <span>Границы с учётом неизвестного · <b>${v.low==null?"—":decimal(v.low)+" – "+decimal(v.high)}</b></span></div>
    <div class="mix">${sources.map(([key,n])=>`<i class="${key}" style="width:${n??0}%"></i>`).join("")}</div>
    <div class="legend">${sources.map(([key,n])=>`<span class="${key}">${sourceLabels[key]} · ${valueText(key,n)}</span>`).join("")}</div>
    <details><summary>Как рассчитаны показатели · ${v.count} критериев</summary>
    <p>Качество · сумма взвешенных баллов ${decimal(v.points)} поделена на оценённый вес ${v.assessed} из ${v.total}. Без оценок балл не выставляется. Успех даёт 10, ошибка 0. Для структурных критериев используем долю файлов в пределах норматива × 10. Ревью может дать промежуточный балл.</p>
    <p>Полнота и автоматизация считаются по весу от всех критериев раздела. Границы показывают итог при оценке неизвестных критериев на 0 и 10. Это не доверительный интервал.</p>
    <p>Зрелость · сумма уровней защиты 0–5 с учётом веса × 2 / общий вес. Повторяющиеся коды учитываются один раз. Стрелки сравнивают запуски одного профиля и версии модели ${esc(d.scoring.version)}.</p></details>
  </section>`;
}
function scoreMatrix(){
  const line=(id,label,group=false)=>{
    const v=d.scoring.scores[id];
    return `<tr class="${group?"group":""}"><td><a href="#${id}">${esc(label)} ↗</a></td>
    ${Object.keys(metricLabels).map(k=>`<td>${valueText(k,v[k])}${deltaText(id,k,v[k])}</td>`).join("")}</tr>`;
  };
  return `<section class="matrix"><div class="row"><h2>Качество по разделам</h2><a href="#history">История →</a></div>
    ${table(["Механизм",...Object.values(metricLabels)],d.navigation.groups.map((g,n)=>
      line("group"+n,g.name,true)+Object.entries(g.tabs).map(([id,label])=>line(id,label)).join("")).join(""))}</section>`;
}
function improvement(item,v){
  const goal=d.goals.rules.find(r=>r.id===item.id);
  const action=item.action||item.next||item.manual||goal?.step||"Проверить журнал и устранить причину сбоя.";
  if(item.score===null) return `${esc(action)} Полнота +${decimal(100*item.weight/v.total)} п. п.`;
  const gain=(10-item.score)*item.weight/v.assessed;
  return `${esc(action)} При 10 баллах качество +${decimal(gain)}.`;
}
function recommendations(){
  const v=d.scoring.scores.overview;
  const rank=i=>(i.status==="fail"?1000:0)+i.weight*(10-(i.score??0));
  const rows=items.filter(i=>i.score!==10).sort((a,b)=>rank(b)-rank(a)).slice(0,3);
  return `<section class="opportunities"><div class="row"><h2>Что улучшить в первую очередь</h2><a href="#gaps">Слепые зоны →</a></div>
  ${rows.map(i=>`<a class="task" href="#${i.area}"><code>${i.id}</code><div><b>${esc(i.title)}</b><small>${improvement(i,v)}</small></div></a>`).join("")||"<p>Все критерии получили 10 баллов.</p>"}</section>`;
}
function evidenceDetails(i,v){
  const m=d.measurements?.[i.metric];
  const evidence=i.manual?i.review?.evidence:i.test;
  const evidenceText=i.score===null?states[i.status]:evidence||runs[i.suite]?.command;
  const observed=m && i.score!==null?`<details><summary>${m.within} / ${m.total} файлов · порог ${m.limit}</summary>${m.issues.map(r=>`<code>${esc(r.file)}${r.line?":"+r.line:""} · ${r.value}</code><br>`).join("")}</details>`:"";
  const share=i.score===null?"—":decimal(i.weight*i.score/v.assessed);
  return `<tr><td class="desc"><code>${i.id}</code> · ${esc(i.title)}<small>${esc(evidenceText||"")}</small>${observed}
    ${i.score!==10?`<small>${improvement(i,v)}</small>`:""}</td>
    <td>${i.weight} · ${decimal(100*i.weight/v.total)}%</td><td>${sourceLabels[i.source]}</td>
    <td>${i.score===null?"—":decimal(i.score)}</td><td>${share}</td><td>${i.level*2}/10</td></tr>`;
}
function scoreDetail(id){
  const v=d.scoring.scores[id];
  if(!v) return "";
  const rows=items.filter(i=>d.scoring.scopes[id].includes(i.id));
  return metricHeader(id)+`<section class="breakdown"><h2>Из чего складывается оценка</h2>
    <p>Вклад равен баллу × вес / оценённый вес. Прогнозы учитывают изменение одного критерия.</p>
    ${table(["Критерий и подтверждение","Вес","Источник","Балл","Вклад","Зрелость"],rows.map(i=>evidenceDetails(i,v)).join(""))}</section>`;
}
function scoreHistory(id){
  const rows=d.history.filter(h=>h.scoring?.version===d.scoring.version && h.mode===d.mode).slice().reverse();
  return `<section><h2>Динамика оценок</h2><p>Текущий профиль и модель · ${esc(d.scoring.version)}. Сравнивайте баллы при сопоставимой полноте.</p>
    ${rows.length?table(["Запуск",...Object.values(metricLabels)],rows.map(h=>`<tr><td>${date(h.time)}</td>${Object.keys(metricLabels).map(k=>`<td>${valueText(k,h.scoring.scores[id]?.[k])}</td>`).join("")}</tr>`).join("")):"<p>Пока нет сопоставимых запусков.</p>"}</section>`;
}
