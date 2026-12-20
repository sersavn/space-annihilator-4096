function engineSummary(){
  const a=d.structure;
  return `<section class="engine"><div class="row"><h2>Границы проверки</h2><a href="#architecture">Архитектура →</a></div>
    <p>Файлов · ${a.files} · строк · ${a.lines} · локальных связей · ${a.edges} · нарушений · ${a.issues} · предупреждений · ${a.warnings}</p>
    <p>${Object.entries(d.languages).map(([ext,count])=>esc(ext)+' · '+count).join(' &nbsp; ')}</p>
    <p>Статические импорты · ${a.parsed} из ${a.files} файлов. Поиск по шаблонам JS/TS, Python и Rust может пропустить динамические связи, алиасы и многострочные импорты. Проверьте <a href="#dependencies">граф зависимостей</a>.</p>
    ${d.profile==='scan'?'<p>Обзор исходников. Для запуска настроенных команд используйте <code>quality-dashboard check</code>.</p>':''}</section>`;
}
function regressionSummary(){
  return '<p>Подключите команду с проверкой бюджета в разделе performance. Время выполнения команды включает запуск процесса.</p>';
}
