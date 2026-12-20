function showAspirations(initialLevel = 2) {
  const {levels,rules} = d.goals;
  const all = items.map(i=>({...i,...rules.find(r=>r.id===i.id)}));
  const steps = levels.map((_,i)=>i).reverse();
  const count = (key,n)=>all.filter(i=>i[key]===n).length;
  const met = all.filter(i=>i.level>=i.target).length;
  const changes = all.filter(i=>i.before!=null && i.level!==i.before);
  const progress = rules.some(i=>i.before!=null)
    ? `Изменили уровень · ${changes.length}` : "Нет базы для сравнения уровней";
  const colors = ["#d18b78","#eab671","#94a9ed","#6cbbef","#4bd1c7","#94f5cd"];
  $("content").innerHTML = `
  <div class="asp">
    <section class="north">
      <svg viewBox="0 0 80 80" width="72" height="72" aria-hidden="true">
        <circle cx="40" cy="40" r="28" fill="none" stroke="#315664"/>
        <path fill="#408891" d="M19 19 40 32 61 19 48 40 61 61 40 48 19 61 32 40Z"/>
        <path fill="#8af4d7" d="M40 0 46 34 80 40 46 46 40 80 34 46 0 40 34 34Z"/>
      </svg>
      <div><h2>Сделать ошибку невозможной</h2>
      <p>Сначала воспроизвести ошибку, затем научиться ловить её автоматически. Если позволяет модель, исключить саму возможность ошибки.</p></div>
      <div class="northCount"><b>${met} <small>/ ${all.length}</small></b> на целевом уровне<small>${progress}</small></div>
    </section>
    <div class="aspGrid">
      <section>
        <div class="row"><h2>Уровни защиты</h2><small>Сейчас → Цель</small></div>
        <div class="scale">${steps.map(n=>`
          <button type="button" data-level="${n}" style="--tone:${colors[n]};--inset:${n*8.3333}%">
            <span class="tier"><i></i><b>${n}</b></span>
            <span>${esc(levels[n][0])}</span>
            <span class="numbers">${count("level",n)} <small>→</small> ${count("target",n)}</span>
          </button>`).join("")}
        </div>
        <p>Нажмите на уровень, чтобы увидеть правила и примеры перехода. Чем выше ступень, тем меньше зависимость от повторных проверок вручную.</p>
      </section>
      <section class="aspDetail">
        <div id="focus"></div>
        <div class="row" id="options">
          <button data-mode="level">Сейчас</button><button data-mode="target">Цель</button>
        </div>
        <div id="goals" aria-live="polite"></div>
      </section>
    </div>
    <section class="journey"><h2>Пример · Как исключить повторную регистрацию</h2>
      <div>${["Человек сверяет адрес со списком.","Тест воспроизводит повторную регистрацию.","Сервис проверяет адрес перед записью.","Запись доступна только через сервис регистрации.","Уникальный индекс исключает дубликаты при одновременной записи."].map((v,n)=>`<div><strong style="color:${colors[n+1]}">0${n+1}</strong> ${v}</div>`).join("")}</div>
      <p>Сохраняйте тесты на границах системы. Для внешних данных, производительности и удобства использования проверки нужны и после рефакторинга.</p>
    </section>
    <p>Текущий и целевой уровни задаются при ревью. Индикатор выполнения теста показан отдельно. <a href="#rules">Все оценки →</a></p>
  </div>`;
  let selected = initialLevel, mode = count("level",selected) ? "level" : "target";
  function update(){
    const n = selected;
    for (const b of document.querySelectorAll(".scale button"))
      b.setAttribute("aria-pressed",Number(b.dataset.level)===n);
    for (const b of document.querySelectorAll("#options button"))
      b.setAttribute("aria-pressed",b.dataset.mode===mode);
    const list=all.filter(i=>i[mode]===n).sort((a,b)=>
      Number(b.level<b.target)-Number(a.level<a.target) || b.priority-a.priority);
    $("focus").innerHTML=`<code style="color:${colors[n]}">УРОВЕНЬ 0${n}</code>
      <h2>${esc(levels[n][0])}</h2><p>${esc(levels[n][1])}</p>`;
    $("goals").scrollTop=0;
    $("goals").innerHTML=list.map(i=>{
      const raised=i.level>=i.target;
      const change=i.before!=null && i.level!==i.before ? " · ранее "+i.before:"";
      return `<article><div class="row"><code>${esc(i.id)} · ${raised?"Цель достигнута":"Уровень "+i.level+" → "+i.target}${change}</code>${pill(i.status)}</div>
        <strong>${esc(i.title)}</strong>
        <p>${esc(raised ? i.manual||"Сохраняйте проверку при изменении реализации." : i.step)}</p></article>`;
    }).join("") || `<p>${mode==="level"?"На этой ступени пока нет правил. Переключитесь на «Цель», чтобы посмотреть запланированные переходы.":"Для этой ступени нет целевых правил."}</p>`;
  }
  for(const b of document.querySelectorAll(".scale button")) b.onclick=()=>{
    selected=Number(b.dataset.level);
    if(!count(mode,selected)) mode=mode==="level"?"target":"level";
    update();
  };
  for(const b of document.querySelectorAll("#options button")) b.onclick=()=>{mode=b.dataset.mode;update()};
  update();
}
