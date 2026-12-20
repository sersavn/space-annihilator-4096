function engineArchitecture(){
  const {graph,structure:a}=d;
  if(!graph)return "";
  const findings=[...graph.issues,...graph.warnings];
  return engineSummary()+`<section><h2>Сигналы для ревью</h2>
    ${findings.length?table(['Файл','Правило','Наблюдение'],findings.map(f=>
      `<tr><td><code>${esc(f.file)}:${f.line}</code></td><td>${esc(f.rule)}</td><td>${esc(f.detail)}</td></tr>`).join('')):'Замечаний нет'}
    <p>Порог размера отправляет код на ревью. Нарушение границы останавливает проверку.</p></section>
    <section><h2>Разрешённые связи между слоями</h2>
    ${table(['Слой','Внешние слои','Изоляция от платформы'],graph.layers.map(l=>
      `<tr><td>${esc(l.name)}</td><td>${esc(l.allow.join(', ')||'—')}</td><td>${!d.portable&&l.pure?'Да':'—'}</td></tr>`).join(''))}
    <p>Файлов в пределах порога длины · ${a.files-a.fileLines} из ${a.files}. ${a.functionLines==null?'':'Функций у порога или выше · '+a.functionLines+'.'}</p></section>`;
}
function dependencyGraph(){
  if(!d.graph)return "";
  const {modules,edges}=d.graph;
  const names=[...new Set([...modules.map(m=>m.file),...edges.map(e=>e.to)])].sort();
  return `<section><h2>Связи модулей</h2>
    <p>Выберите файл, чтобы увидеть его потребителей и зависимости. Номера строк указывают на первое обращение. Внешние библиотеки не входят в граф локальных связей.</p>
    <div class="filters"><select aria-label="Модуль" id="module">${names.map(name=>`<option ${name===d.focusModule?'selected':''}>${esc(name)}</option>`).join('')}</select></div>
    <div id="neighbors"></div>
    <details><summary>Все модули · ${modules.length}</summary>${table(['Файл','Слой','Строки','Зависимости'],modules.map(m=>
      `<tr><td><code>${esc(m.file)}</code></td><td>${esc(m.layer)}</td><td>${m.lines}</td><td>${m.dependencies}</td></tr>`).join(''))}</details></section>`;
}
function bindGraph(){
  const select=$('module');
  if(!select)return;
  function draw(){
    const name=select.value;
    const rows=(incoming)=>d.graph.edges.filter(e=>e[incoming?'to':'from']===name).map(e=>{
      const target=e[incoming?'from':'to'];
      return `<button class="edge" data-module="${esc(target)}">${esc(target)} <small>· ${esc(e.from)}:${e.line}</small></button>`;
    }).join('')||'<p>Нет локальных связей</p>';
    $('neighbors').innerHTML=`<div class="split"><div><h3>Кто использует файл</h3>${rows(true)}</div><div><h3>От чего он зависит</h3>${rows(false)}</div></div>`;
    for(const b of $('neighbors').querySelectorAll('button')) b.onclick=()=>{select.value=b.dataset.module;draw()};
  }
  select.onchange=draw;
  draw();
}
