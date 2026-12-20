function engineSummary(){
  const a=d.structure;
  if(!a)return '';
  return `<section class="engine"><div class="row"><h2>Границы проверки</h2><a href="#architecture">Архитектура →</a></div>
    <p>В графе · ${a.rust} файлов Rust и ${a.files-a.rust} JS/TS · ${a.lines} строк · ${a.edges} связей · ${a.issues} нарушений · ${a.warnings} сигналов размера.</p>
    <p>Профиль движения · 4 096 кораблей. Готовность боя и соответствие оригиналу проверяются <a href="#product">отдельно от качества кода</a>.</p></section>`;
}
function productPage(){
  const p=d.product;
  if(!p)return '<p>Для первой проверки нужен полный запуск.</p>';
  return `<section><div class="row"><h2>Соответствие Space Annihilator</h2><a href="product.json">Данные ↗</a></div>
    <p>Отдельная оценка игры · ${esc(p.signature)} · ${p.stale?'результаты устарели':date(p.time)}. Не входит в балл качества кода.</p>
    <p><a href="../../GAME-REQUIREMENTS.md">Требования</a> · <a href="../gameplay-audit.md">Аудит оригинала</a> · <a href="../../MOVEMENT.md">Стенд движения</a></p>
    ${table(['Код','Что проверяем','Статус'],p.items.map(i=>`<tr><td>${esc(i.id)}</td><td class="desc">${esc(i.title)}<small>${esc(i.manual||i.next||'')}</small><small>${esc(i.review?.evidence||'')}</small></td><td>${pill(i.status)}</td></tr>`).join(''))}</section>`;
}
function regressionSummary(){
  const probe=d.performance?.items?.[0];
  const ms=n=>decimal(n)+' мс';
  const label=d.stale?'Замер устарел':d.mode==='fast'?'Нужен полный профиль':!probe?'Нет замера':
    probe.before==null?'Нет сопоставимого замера другой версии':
    (probe.slower?'Рост времени, повторите проверку. ':'')+'Предыдущая медиана · '+ms(probe.before);
  return `<section><div class="row"><h2>Движение · 4 096 кораблей</h2><a href="performance.json">История JSON ↗</a></div>
    <p>CPU без графики. 120 шагов прогрева и 600 измерений. Отклонение по времени служит сигналом для проверки. <a href="../../MOVEMENT.md">Отдельные замеры кадров и памяти ↗</a></p>
    ${probe&&!d.stale?table(['Потоки','Медиана','p95','Максимум','Свыше 16,67 мс'],`<tr><td>${probe.threads}</td><td>${ms(probe.median)}</td><td>${ms(probe.p95)}</td><td>${ms(probe.max)}</td><td>${probe.over} / 600</td></tr>`):''}
    <p>${label}</p></section>
    ${probe?.helm?.length&&!d.stale?`<section><h2>Finch · время шага CPU</h2>
      <p>100 серий по 600 тиков после 10 серий прогрева. Процентили средних по сериям, без рендера и загрузки профиля.</p>
      ${table(['Управление','Медиана, нс','p95, нс'],probe.helm.map(h=>
        `<tr><td>${h.mode==='pilot'?'Пилот':'Капитан'}</td><td>${decimal(h.medianNs)}</td><td>${decimal(h.p95Ns)}</td></tr>`).join(''))}</section>`:''}
    ${archiveSection()}`;
}
function archiveSection(){
  const rows=d.archiveMetrics;
  if(!rows?.length)return "";
  return `<section><h2>Архив стенда движения</h2>
    <p>Ручные замеры прошлой версии. FPS по интервалам журнала, CPU процесса относительно одного ядра, GPU всего устройства. Прочерк означает отсутствие данных. Эти записи не влияют на балл.</p>
    ${table(['Журнал','FPS','CPU','GPU','Пик RSS'],rows.map(r=>
      `<tr><td><a href="../movement/${r.platform}.txt">${r.platform==='desktop'?'Native':'WebGPU'} ↗</a></td><td>${r.fps}</td><td>${r.cpu?r.cpu+'%':'—'}</td><td>${r.gpu?r.gpu+'%':'—'}</td><td>${r.rss?r.rss+' KiB':'—'}</td></tr>`).join(''))}</section>`;
}
