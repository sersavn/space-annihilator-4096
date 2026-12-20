import {minimumFPS} from './metrics.mjs'

const format=n=>Number.isFinite(n)?n.toFixed(1):'—'
const guide=1000/minimumFPS

// One plot per sampling window. The dashed line is the 60 FPS interval.
function plot(line,values){
  const dx=200/Math.max(1,values.length-1)
  const points=values.map((ms,i)=>
    (i*dx).toFixed(1)+','+Math.max(1,32-ms*16/guide).toFixed(1))
  line.setAttribute('points',points.join(' '))
}

export function performanceOverlay(){
  const panel=document.createElement('div')
  panel.id='perf-mini'
  panel.hidden=true
  panel.setAttribute('aria-label','F7 · Производительность')
  panel.innerHTML=`
    <div><strong></strong><span>1% LOW <b></b></span></div>
    <section>
      <svg viewBox="0 0 200 32" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 16H200" stroke="#9eb3c9" stroke-dasharray="3 3"/>
        <polyline fill="none" stroke="currentColor" stroke-width="1.5"/>
      </svg>
      <div class="frame-time"></div>
      <div class="work-time"></div>
    </section>`
  document.body.append(panel)
  const title=panel.querySelector('strong')
  const low=panel.querySelector('b')
  const graph=panel.querySelector('polyline')
  const frame=panel.querySelector('.frame-time'), work=panel.querySelector('.work-time')
  function update(p){
    if(panel.hidden)return
    panel.classList.toggle('idle',!p.fps)
    title.textContent=p.fps?format(p.fps)+' FPS':'F7 · Нет кадров'
    if(!p.fps)return
    low.textContent=format(p.low)
    frame.textContent='Кадр '+format(p.frame)+' · пик '+format(p.max)+' мс'
    work.textContent='p95 CPU '+format(p.cpuP95)+' · GPU '+format(p.gpuP95)+' мс'
  }
  addEventListener('keydown',event=>{
    if(event.code!=='F7'||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return
    event.preventDefault()
    if(event.repeat)return
    panel.hidden=!panel.hidden
    if(!panel.hidden){
      update({})
      title.textContent='F7 · Ожидание кадра'
    }
  })
  return {update,intervals(values){if(!panel.hidden && values.length)plot(graph,values)}}
}
