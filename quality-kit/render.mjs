import {readFileSync} from 'node:fs'
const css = readFileSync(new URL('style.css',import.meta.url),'utf8')
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const time = iso => iso.slice(0,19).replace('T',' ')+' UTC'
const section = (name,body) => '<section><h2>'+esc(name)+'</h2>'+body+'</section>'
function table(headers,rows) {
  const cells = (tag,row) => '<tr>'+row.map(v=>'<'+tag+'>'+esc(v)+'</'+tag+'>').join('')+'</tr>'
  return '<table><thead>'+cells('th',headers)+'</thead><tbody>'+rows.map(row=>cells('td',row)).join('')+'</tbody></table>'
}
function findings(label,rows) {
  return section(label,rows.length ? table(['Файл','Строка','Правило','Детали'],
    rows.map(r=>[r.file,r.line,r.rule,r.detail])) : '<p>Замечаний нет</p>')
}
function change(now,before,key) {
  if (!before || before.profile !== now.profile) return '—'
  const d = now[key]-before[key]
  return d>0?'+'+d:String(d)
}
export function render(config,{summary:s,issues,warnings,checks,modules,edges},history) {
  const before = history[1]
  const metrics = {files:'Файлы',lines:'Строки',edges:'Связи',issues:'Нарушения',warnings:'Сигналы размера',failed:'Сбои проверок'}
  const cards = ['files','issues','warnings','failed'].map(key=>
    `<div class="card ${key==='files'?'info':!s[key]?'good':key==='warnings'?'warn':'bad'}">${metrics[key]}<b>${s[key]}</b><small>Δ ${change(s,before,key)}</small></div>`).join('')
  const layers = config.layers.map(layer=>{
    const files = modules.filter(m=>m.layer===layer.name)
    const n = files.reduce((total,m)=>total+m.lines,0)
    return `<div class="task"><div style="flex:1">${esc(layer.name)}<div class="track"><span style="width:${100*n/(s.lines||1)}%"></span></div></div><small>${files.length} файл. · ${n} стр.</small></div>`
  }).join('')
  const results = checks.map(c=>`<details ${c.ok?'':'open'}><summary><span class="pill ${c.ok?'good':'bad'}">${c.ok?'PASS':'FAIL'}</span> ${esc(c.name)}</summary><pre>${esc(c.output||'Нет сообщений')}</pre></details>`).join('')
  const pages = {
    overview:['Обзор','<div class="cards">'+cards+'</div><div class="split">'+section('Слои · доля строк',layers)+section('Проверки',results)+'</div>'+findings('Архитектурные нарушения',issues)+findings('Сигналы для ревью',warnings)],
    architecture:['Архитектура',section('Границы',table(['Слой','Разрешённые внешние слои','Изоляция'],config.layers.map(l=>[l.name,l.allow.join(', ')||'—',l.pure?'Да':'—'])))+
      section('Исходные файлы',table(['Путь','Слой','Строки','Импорты'],modules.map(m=>[m.file,m.layer,m.lines,m.dependencies])))+
      section('Локальные зависимости',table(['Откуда','Строка','Куда'],edges.map(e=>[e.from,e.line,e.to])))],
    history:['История',section('Динамика запусков',table(['Время','Исходники','Профиль',...Object.values(metrics)],history.map(h=>[time(h.date),h.source,h.profile,...Object.keys(metrics).map(k=>h[k])])))],
    gaps:['Слепые зоны',section('Область проверки','<code>'+esc(config.roots.join(', '))+'</code><p>Анализ импортов JS и TS не проверяет поведение во время исполнения. Порог размера служит подсказкой для ревью.</p>')+
      section('Открытые вопросы',config.gaps.map(g=>'<div class="task">'+esc(g)+'</div>').join(''))]
  }
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(config.name)} · Качество кода</title><style>${css}</style>
  <header><div class="wrap bar"><b>${esc(config.name)}</b> / CODE QUALITY</div></header>
  <main class="wrap"><div class="title"><h1>Качество кода</h1><small>${time(s.date)} · ${s.source}</small></div>
  <p>${!before?'Первый запуск':before.profile===s.profile?'Δ к предыдущему запуску от '+time(before.date):'Профиль изменился. Сравнение отключено.'}</p>
  <nav>${Object.entries(pages).map(([id,[name]])=>'<a href="#'+id+'">'+name+'</a>').join('')}</nav>
  ${Object.entries(pages).map(([id,[,body]])=>'<div id="'+id+'">'+body+'</div>').join('')}</main>
  <script>
  function show(){
    const id=document.getElementById(location.hash.slice(1))?.id||'overview'
    for(const a of document.querySelectorAll('nav a')){
      const active=a.hash==='#'+id
      a.toggleAttribute('aria-current',active)
      document.querySelector(a.hash).hidden=!active
    }
    window.scrollTo(0,0)
  }
  onhashchange=show
  show()
  </script></html>`
}
