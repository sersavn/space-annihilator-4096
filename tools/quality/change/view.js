function changeView(){
  const c=d.change, diff=c.diff, before=c.beforeStructure;
  const delta=diff?.rows.reduce((sum,r)=>sum+r.delta,0);
  const counts=[
    ["Изменено файлов",diff?.rows.length,"Включая новые и удалённые"],
    ["Зависимые файлы",diff?.indirect.length,"За пределами правки"],
    ["Связанные тестовые файлы",diff?.tests.length,"По цепочкам импорта"],
    ["Без связи с тестами",diff?.rows.filter(r=>!r.tests.length).length,"Требуют внимания"]
  ];
  const metrics=counts.map(([label,n,note],i)=>`<div class="card ${i===3&&n?"warn":"info"}">${label}<b>${n??"—"}</b><small>${note}</small></div>`).join("");
  const versions=`<code>${esc(c.from??"Нет снимка")} → ${esc(c.signature)}</code>`;
  return `<div class="cards">${metrics}</div><div class="split">
    <section><div class="row"><h2>Влияние правок · относительно прошлого снимка исходников</h2>${versions}</div>
    ${diff?`<p>Изменение числа строк кода и стилей · ${delta>0?"+":""}${delta}</p>`:"<p>Первое сравнение появится после следующего запуска.</p>"}
    ${before&&d.structure&&!d.stale?`<p>Крупные файлы · ${before.fileLines} → ${d.structure.fileLines}<br>Высокая связность · ${before.dependencies} → ${d.structure.dependencies}</p>`:""}
    <p><a href="#performance">Регрессии производительности →</a></p>
    <a href="review-request.json">Задание для ревью ↗</a></section>
    <section><div class="row"><h2>${d.portable?"Решение по изменениям":"Проверка исправлений"}</h2><a href="#manual">Ревью · ${c.review.accepted.length} →</a></div>
    ${d.portable?'<p>Заполните шаблон и сохраните в feedback.json рядом с отчётом. Повторите запуск на тех же исходниках.</p>':c.cases.map(r=>`<p>${esc(r.name)}</p><div class="row"><a href="regressions/${encodeURIComponent(r.red.log)}">До · ошибка</a>
    ${r.green?`<a href="regressions/${encodeURIComponent(r.green.log)}">После · успех</a>`:""}
    ${r.verified?pill("pass"):"Текущая версия не подтверждена"}</div>`).join("")||"<p>Нет записанных воспроизведений. Используйте npm run quality:regression.</p>"}
    ${reviewIssues()}</section></div>${diff?impactView(diff):""}`;
}
function impactView(diff){
  const list=files=>files.length?`<details><summary>${files.length}</summary>${files.map(f=>`<code>${esc(f)}</code>`).join("<br>")}</details>`:"—";
  const kinds={edited:"Изменён",added:"Добавлен",deleted:"Удалён"};
  return `<section class="impact"><h2>Область влияния</h2><p>Статические импорты обеих версий. Динамическая загрузка, шаблоны и данные могут быть не видны. Связь с тестом не доказывает покрытие.</p>
  ${table(["Файл","Статус","Δ строк","Прямые связи","Все зависимые","Тестовые файлы"],diff.rows.map(r=>`<tr><td><code>${esc(r.file)}</code></td><td>${kinds[r.kind]}</td><td>${r.delta}</td><td>${r.direct}</td><td>${list(r.downstream)}</td><td>${list(r.tests)}</td></tr>`).join(""))}</section>`;
}
function reviewIssues(){
  return d.change.review.issues.map(issue=>`<p class="review-error">${esc(issue)}</p>`).join("");
}
function reviewView(){
  const {accepted,recurring,change}=d.change.review;
  return `<section><div class="row"><h2>Ревью изменений</h2><a href="review-request.json">Шаблон · ${esc(d.change.signature)} ↗</a></div>
  ${reviewIssues()}${change?.decision?`<p>${esc(change.decision)} · ${esc(change.reason??"")} · ${esc(change.alternatives??"")}</p>`:""}
  ${change?.exception?`<p>Исключение · ${esc(change.exception)}</p>`:""}
  ${accepted.map(r=>`<p>${esc(r.reviewer)} · ${esc(r.lens)} · ${esc(r.verdict)} · ${esc(r.evidence)}</p>${r.findings.map(f=>`<p>${esc(f.key)} · ${esc(f.detail)}</p>`).join("")}`).join("")||"<p>Для этой версии отзывы не поступали.</p>"}
  <h2>Повторяющиеся замечания</h2>
  ${recurring.length?table(["Замечание","Версий","Правило","Тест"],recurring.map(f=>`<tr><td class="desc">${esc(f.key)} · ${esc(f.detail)}</td><td>${f.count}</td><td>${esc(f.rule??"Добавить правило")}</td><td>${f.protected?pill("pass"):"Нет подтверждения"}</td></tr>`).join("")):"<p>Появятся при совпадении ключа в двух разных версиях.</p>"}</section>`;
}
