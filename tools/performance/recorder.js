const get=id=>document.getElementById(id)
let pick
const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—'
let clips=[]
function unpack(clip){
  return clip.samples.map(([t,m,...values])=>({
    t,mode:clip.modes[m],...Object.fromEntries(clip.keys.map((key,i)=>[key,values[i]]))
  }))
}
function plot(clip,frames){
  const canvas=get('timeline'),w=canvas.clientWidth,h=canvas.clientHeight
  canvas.width=w*devicePixelRatio
  canvas.height=h*devicePixelRatio
  const c=canvas.getContext('2d')
  c.scale(devicePixelRatio,devicePixelRatio)
  const start=clip.manual?frames[0].t:-1000
  const end=Math.max(clip.manual?1:500,frames.at(-1).t+frames.at(-1).ms)
  const x=t=>42+(t-start)/(end-start)*(w-57)
  const max=Math.max(90,...frames.map(f=>1000/f.ms))
  const y=f=>h-30-f/max*(h-65)
  c.font='11px monospace'
  for(const fps of [0,30,60,max]){
    c.fillStyle='#acc6da'
    c.fillText(Math.round(fps),3,y(fps)+4)
    c.fillStyle=fps===60?'#49627a':'#203549'
    c.fillRect(42,y(fps),w-56,1)
  }
  for(let t=Math.ceil(start/500)*500;t<=end;t+=500){
    c.fillStyle=t?'#acc6da':'#ff8686'
    c.fillText(t+'',x(t)-10,h-8)
  }
  c.fillStyle='#ff86862e'
  c.fillRect(x(0),26,x(frames.find(f=>f.t===0).ms)-x(0),h-55)
  c.strokeStyle='#76f0d5'
  c.lineWidth=2
  c.beginPath()
  for(const f of frames){
    c.lineTo(x(Math.max(start,f.t)),y(1000/f.ms))
    c.lineTo(x(f.t+f.ms),y(1000/f.ms))
  }
  c.stroke()
  clip.actions.forEach(([t],i)=>{
    c.fillStyle='#ffbb72'
    c.fillRect(x(t),25,1,h-55)
    c.fillText(i+1,x(t)-3,15)
  })
}
// Evidence for investigation, never a causal attribution.
export function classify(frame,period){
  const {ms,cpu,gpu,heapDelta}=frame
  const level=ms>50?'Сильная задержка':ms>25?'Задержка':ms>1000/60?'Отклонение':'В норме'
  const hints=[]
  if(frame.shaders>0)hints.push('Компиляция шейдеров')
  if(frame.buffers>0||frame.uploads>0)hints.push('Загрузка WebGL')
  if(heapDelta < -8)hints.push('Снижение heap · возможна GC')
  if(cpu>=ms*.6)hints.push('Высокое время CPU')
  if(gpu>=ms*.6)hints.push('Высокое время GPU')
  if(!hints.length && ms>1000/60){
    if(period>0 && ms<=period*1.1 && ms<=25)hints.push('Близко к ритму вывода')
    else if(Number.isFinite(cpu)&&Number.isFinite(gpu)&&cpu+gpu<ms*.6)
      hints.push('Возможна задержка браузера или вывода')
    else hints.push('Причина неизвестна')
  }
  return [level,...hints].join(' · ')
}

export function clipSummary(frames){
  const values=k=>frames.map(f=>f[k]).filter(Number.isFinite).sort((a,b)=>a-b)
  const ms=values('ms'),gpu=values('gpu')
  const p95=a=>a[Math.ceil(a.length*.95)-1]
  const period=ms.length>=10?ms[Math.floor(ms.length/2)]:undefined
  const fps=1000*ms.length/ms.reduce((sum,n)=>sum+n,0)
  return {period,fps,cpu:p95(values('cpu')),gpu:p95(gpu),samples:gpu.length}
}

function diagnose(frames,clip){
  const {period,fps,cpu,gpu,samples}=clipSummary(frames)
  const index=frames.findIndex(f=>f.t===0)
  const hit=frames[index],previous=frames[index-1]
  if(Number.isFinite(previous?.heap)&&Number.isFinite(hit.heap))hit.heapDelta=hit.heap-previous.heap
  const intro=clip.manual?'F6 · '+fmt(clip.duration/1000)+' с · Самый долгий кадр ':'Опорный кадр '
  get('finding').textContent=intro+fmt(hit.ms)+' мс · '+hit.mode+' — '+classify(hit,period)
  get('clipStats').textContent='Вывод '+fmt(fps)+' FPS · Движок p95 CPU '+fmt(cpu)+' мс · GPU '+fmt(gpu)+
    ' мс ('+samples+'/'+frames.length+' замеров) · Свыше 25 мс — '+frames.filter(f=>f.ms>25).length
}
function render(){
  const clip=clips.find(c=>String(c.at)===pick.value)??clips[0]
  get('incident').hidden=!clip
  get('trace').disabled=!clip
  if(!clip)return
  const frames=unpack(clip)
  plot(clip,frames)
  diagnose(frames,clip)
  get('actions').textContent=clip.actions.map(([t,name],i)=>
    (i+1)+' · '+(t>0?'+':'')+Math.round(t)+' мс · '+name).join('　/　')||'Действий рядом с пиком нет'
  const body=get('details')
  body.replaceChildren(...frames.map(f=>{
    const tr=document.createElement('tr')
    if(!f.t)tr.className='hit'
    for(const value of [f.t,1000/f.ms,f.ms,f.cpu,f.gpu,f.sim,f.physics,f.collision,f.render,f.heap,f.calls,f.dx,f.dy]){
      const td=document.createElement('td')
      td.textContent=fmt(value)
      tr.append(td)
    }
    return tr
  }))
  body.parentElement.parentElement.scrollTop=Math.max(0,body.querySelector('.hit').offsetTop-125)
}
export function recorder(rows,flight){
  const next=rows.flatMap(r=>r.clips??[]).reverse()
  if(flight)next.unshift(flight)
  if(next.length===clips.length && next[0]?.at===clips[0]?.at && pick.options.length)return
  clips=next
  const selected=pick.value
  pick.replaceChildren(new Option(clips.length?'Последний эпизод':'Пока нет эпизодов',''),
    ...clips.map(c=>new Option((c.manual?'F6 · ':'')+new Date(c.at).toLocaleTimeString('ru')+' · '+fmt(c.samples.find(f=>f[0]===0)[2])+' мс',c.at)))
  if(clips.some(c=>String(c.at)===selected))pick.value=selected
  render()
}
export function initRecorder(){
  pick=get('clip')
  pick.onchange=render
  get('trace').onclick=download
  window.addEventListener('resize',()=>{if(clips.length)render()})
}
function download(){
  const clip=clips.find(c=>String(c.at)===pick.value)??clips[0]
  const events=[]
  for(const {t,ms,mode,...data} of unpack(clip)){
    const ts=Math.round((t+5000)*1000)
    events.push({pid:1,tid:1,ts,ph:'X',name:mode,dur:Math.round(ms*1000),args:data})
    const args=Object.fromEntries(Object.entries(data).filter(([,v])=>Number.isFinite(v)))
    if(Object.keys(args).length)events.push({pid:1,tid:2,ts,ph:'C',name:'Frame metrics',args})
  }
  for(const [t,name] of [[0,clip.manual?'Slowest frame':'Stutter'],...clip.actions]){
    events.push({pid:1,tid:3,ts:Math.round((t+5000)*1000),ph:'i',s:'t',name})
  }
  const a=document.createElement('a')
  a.download='stutter-'+clip.at+'.json'
  a.href=URL.createObjectURL(new Blob([JSON.stringify({traceEvents:events})],{type:'application/json'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
