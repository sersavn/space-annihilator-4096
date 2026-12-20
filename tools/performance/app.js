import {recorder,initRecorder,classify} from "./recorder.js"
initRecorder()
const el=id=>document.getElementById(id)
const fmt=(n,d=2)=>Number.isFinite(n)?n.toFixed(d):'—'
const time=at=>new Date(at).toLocaleTimeString('ru')
const picker=el('sessions')
let rows=[],request=0
function tag(name,text){
  const node=document.createElement(name)
  node.textContent=text
  return node
}
function row(values){
  const tr=tag('tr','')
  for(const value of values) tr.append(tag('td',value))
  return tr
}
function plot(series,end){
  const c=el('plot'), w=c.clientWidth,h=c.clientHeight
  c.width=w*devicePixelRatio;c.height=h*devicePixelRatio
  const ctx=c.getContext('2d')
  ctx.scale(devicePixelRatio,devicePixelRatio)
  const max=Math.max(33.34,...series.map(p=>p.p95||0))
  const x=t=>40+(w-50)*(1-(end-t)/60000)
  const y=v=>h-23-v*(h-36)/max
  ctx.font='11px monospace'
  for(const v of [0,1000/60,max]){
    ctx.fillStyle='#a0b4c8'
    ctx.fillText(fmt(v,1),1,y(v)+4)
    ctx.strokeStyle=v===1000/60?'#557796':'#263a50'
    ctx.beginPath();ctx.moveTo(40,y(v));ctx.lineTo(w,y(v));ctx.stroke()
  }
  for(let t=0;t<=60;t+=15) ctx.fillText('−'+t+'с',x(end-t*1000)-20,h-3)
  for(const [key,color] of [['p95','#ffbb72'],['frame','#76f0d5']]){
    ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath()
    let last=0
    for(const p of series){
      if(!p[key]) continue
      if(p.at-last>2200) ctx.moveTo(x(p.at)-2,y(p[key]))
      ctx.lineTo(x(p.at),y(p[key]))
      last=p.at
    }
    ctx.stroke()
  }
}
function readings(p){
  const cards=[['Вывод · FPS',p.fps],['1% Low',p.low],['Кадр · мс',p.frame],['p95 · мс',p.p95]]
  el('cards').replaceChildren(...cards.map(([name,value])=>{
    const card=tag('article',name)
    const number=tag('b',fmt(value,1))
    if((name==='Вывод · FPS'&&value<60)||(name.includes('мс')&&value>1000/60)) number.className='gold'
    card.append(number)
    return card
  }))
  el('pacing').textContent=p.period?
    'Ритм вызовов ≈ '+fmt(1000/p.period,1)+' Гц · Разброс p95 '+fmt(p.jitter)+' мс · Пропущено периодов ≈ '+p.missed+
    ' · 0,1% Low '+fmt(p.lowPointOne,1):'Для оценки ритма нужно 10 интервалов в пакете.'
  const budget=1000/(p.targetFPS||75)
  el('capacity').replaceChildren(...['cpu','gpu'].map(key=>{
    const ms=p[key+'P95'],n=p[key+'Samples']
    const card=tag('div',key.toUpperCase()+' · p95 · '+(n??0)+' замеров')
    const value=tag('b',fmt(ms)+' мс')
    if(ms>budget)value.className='gold'
    const gauge=tag('meter','')
    gauge.min=0;gauge.max=budget;gauge.value=ms??0
    gauge.hidden=!Number.isFinite(ms)
    card.append(value,gauge,tag('small',Number.isFinite(ms)?
      'Запас '+fmt(budget-ms)+' мс · '+fmt(100*(1-ms/budget),1)+'%':'Нет покадровых замеров'))
    return card
  }))
  const metrics=[
    ['CPU · среднее, мс',p.cpu],['GPU · среднее, мс',p.gpu],
    ['Симуляция · вызов Wasm, мс',p.sim],['Физика · тик, мс',p.physics,4],
    ['Столкновения · шаг, мс',p.collision,4],['Рендер CPU · вызов, мс',p.render],
    ['JS heap · МиБ',p.heap,1],['Память WASM · МиБ',p.wasmBytes/1048576],
    ['Структуры 3D-мира · КиБ',p.worldBytes/1024,1],
    ['Вызовы отрисовки',p.calls,0],
    ['Треугольники',p.triangles,0],['Точки',p.points,0],['Геометрии в памяти',p.geometries,0]
  ]
  el('costs').replaceChildren(...metrics.flatMap(([k,v,d])=>[tag('dt',k),tag('dd',fmt(v,d))]))
}
function worlds(runs){
  const run=runs.find(r=>r.items[0]?.status==='pass'&&r.items[0].worlds?.native.length&&r.items[0].worlds.wasm.length)
  el('worldRun').textContent=run?new Date(run.time).toLocaleString('ru')+' · '+run.signature+' · '+run.environment:
    'Для замера запустите npm run quality.'
  const data=run?.items[0].worlds
  el('worlds').replaceChildren(...(data?.native??[]).map(n=>{
    const w=data.wasm.find(sample=>sample.ships===n.ships)
    const cells=s=>[fmt(s?.median,4),fmt(s?.p95,4),fmt(s?.p99,4),fmt(s?.bytes/1024,1)]
    return row([n.ships,...cells(n),...cells(w)])
  }))
}
function history(runs){
  const ok=runs.filter(r=>r.items[0]?.status==='pass')
  const a=ok[0], item=a?.items[0]
  const b=ok.find(r=>r.signature!==a.signature && r.environment===a.environment && r.items[0].threads===item.threads)
  el('baseline').textContent=a?new Date(a.time).toLocaleString('ru')+' · '+a.signature+' / '+(b?.signature||'Нет сопоставимой версии'):'Запустите npm run quality'
  el('env').textContent=a? a.environment+' · '+item.threads+' потоков · без графики. Рост времени выделен при +20%.':''
  el('bench').replaceChildren()
  if(!a)return
  function add(name,m,p95,prev){
    const delta=prev?100*(m/prev-1):null
    const tr=row([name,fmt(m,4),fmt(p95,4),fmt(prev,4),delta==null?'—':(delta>0?'+':'')+fmt(delta,1)+'%'])
    if(delta>20)tr.lastChild.className='gold'
    el('bench').append(tr)
  }
  add('Флот · мс/тик',item.median,item.p95,b?.items[0].median)
  for(const h of item.helm) add('Finch · '+(h.mode==='manual'?'капитан':'пилот')+' · нс/тик',h.medianNs,h.p95Ns,b?.items[0].helm.find(v=>v.mode===h.mode)?.medianNs)
  for(const test of item.deck??[]) add(test.name+' · мкс/тик',test.median,test.p95,b?.items[0].deck?.find(v=>v.name===test.name)?.median)
}
function drops(){
  const packets=rows.filter(p=>Array.isArray(p.drops))
  const count=packets.reduce((n,p)=>n+p.drops.length,0)
  const frames=packets.reduce((n,p)=>n+(p.frames||0),0)
  const delayed=packets.reduce((n,p)=>n+p.drops.filter(d=>d.ms>25).length,0)
  el('dropCount').textContent=frames?
    (picker.value?'Архив':'Последние 120 пакетов')+' · ниже 60 FPS — '+count+' из '+frames+' · из них дольше 25 мс — '+delayed:
    'Нет новых данных. Откройте обновлённую игру и начните полёт.'
  const latest=[]
  for(let i=packets.length-1;i>=0 && latest.length<60;i--){
    for(const d of [...packets[i].drops].reverse())if(latest.length<60){
      const packet=packets[i]
      const detail=packet.spikes?.find(s=>s.at===d.at)
      latest.push({...detail,...d,period:packet.period})
    }
  }
  el('drops').replaceChildren(...latest.map(d=>{
    const stamp=time(d.at)+'.'+String(d.at%1000).padStart(3,'0')
    const related=d.actions.map(a=>a.name+' ('+(a.at>d.at?'+':'')+(a.at-d.at)+' мс)').join(' · ')
    return row([stamp,fmt(d.ms,3),fmt(1000/d.ms,2),classify(d,d.period),d.mode,related||'—'])
  }))
}
function spikes(){
  const packets=rows.filter(r=>Array.isArray(r.bins))
  const totals=[0,1,2].map(i=>packets.reduce((sum,r)=>sum+r.bins[i],0))
  const frames=packets.reduce((sum,r)=>sum+(r.frames||0),0)
  const labels=['До 16,67 мс','16,67–25 мс','25–50 мс','Более 50 мс']
  el('bins').replaceChildren(...[frames-totals.reduce((a,b)=>a+b),...totals].map((n,i)=>
    tag('b',labels[i]+' · '+n)))
  const list=packets.flatMap(r=>r.spikes||[]).filter(s=>s.ms>+el('threshold').value)
    .sort((a,b)=>b.ms-a.ms).slice(0,60)
  el('spikes').replaceChildren(...list.map(s=>{
    const stamp=time(s.at)+'.'+String(s.at%1000).padStart(3,'0')
    const tr=row([stamp,fmt(s.ms),classify(s),fmt(s.cpu),fmt(s.gpu),fmt(s.render),fmt(s.sim),
      fmt(s.physics,4),fmt(s.collision,4),fmt(s.heap,1),...['buffers','uploads','shaders'].map(k=>
        s.calls==null?'—':s[k]??0),[s.action,s.mode].filter(Boolean).join(' / ')])
    tr.children[1].className=s.ms>50?'red':'gold'
    return tr
  }))
  el('detail').textContent=!packets.length?'В этой записи нет покадровых данных. Откройте обновлённую игру.':
    (list.length?'':'Превышений выбранного порога нет. ')+(picker.value?'Архив':'Последние 120 пакетов')+' · '+frames+' кадров'
}
el('threshold').onchange=spikes
function show(data){
  const id=picker.value
  const list=[new Option('Текущая сессия',''),...data.list.map(s=>new Option(new Date(s.start).toLocaleString('ru'),s.id))]
  if(picker!==document.activeElement){
    picker.replaceChildren(...list)
    picker.value=id
  }
  rows=data.rows
  const p=rows.at(-1)??{}
  const active=!id && Date.now()-p.at<3500
  el('state').textContent=id?'Архив':active?(p.finish?'Запись завершена':p.recording?'● Запись F4':'● Эфир · RAM'):'Ожидание кадра'
  el('mode').textContent=p.mode||'Откройте ангар и начните полёт'
  el('time').textContent=p.at?'Последний замер · '+time(p.at):''
  el('hint').textContent=!p.frames?'Показан последний пакет с кадрами, если он есть. Для непрерывного замера оставьте игру видимой.':
    'Дольше 16,67 мс · '+p.over+' из '+p.frames+' кадров за интервал. Пик '+fmt(p.max)+' мс.'
  drops()
  spikes()
  recorder(rows,data.flight)
  readings(rows.findLast(r=>r.frames>0)??p)
  plot(rows.filter(r=>p.at-r.at<=60000),p.at||Date.now())
  const events=rows.flatMap(r=>r.events.map(e=>row([time(e.at),e.name,fmt(r.fps,1),fmt(r.max)])))
  el('events').replaceChildren(...events.reverse())
  el('export').disabled=!p.id
  worlds(data.runs)
  history(data.runs)
}
async function refresh(){
  if(document.hidden && rows.length && !picker.value)return
  const n=++request
  try{
    const data=await (await fetch('/data?id='+picker.value)).json()
    if(n===request)show(data)
  }catch{el('state').textContent='Нет связи с сервером'}
}
picker.onchange=refresh
el('export').onclick=()=>{
  const a=document.createElement('a')
  a.href='/data?id='+rows.at(-1).id
  a.download='session-'+rows.at(-1).id+'.json'
  a.click()
}
refresh()
setInterval(refresh,1000)
el('run').onclick=()=>{
  const result=el('result')
  result.hidden=false
  result.src='http://127.0.0.1:8000/hangar/benchmark.html'
  el('run').textContent='Перезапустить тест'
}
