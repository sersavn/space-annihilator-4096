import {performanceOverlay} from './performance-overlay.js'
import {flightButton} from './flight-button.js'
import {sampler,frameTrace,targetFPS,minimumFPS} from './metrics.mjs'

const endpoint = 'http://127.0.0.1:4187/sample'
const local = ['http://localhost:8000','http://127.0.0.1:8000'].includes(location.origin)
const fmt = n => Number.isFinite(n) ? n.toFixed(2) : '—'

function overlay() {
  const panel = document.createElement('pre')
  panel.id='perf-details'
  panel.hidden = true
  panel.style.cssText = 'position:fixed;z-index:99;left:10px;background:#04111bee;color:#8af5db;padding:12px;border:1px solid #365668;border-radius:8px;pointer-events:none;font:12px/1.6 monospace;margin:0'
  document.body.append(panel)
  return panel
}

function print(panel,p,recording,connected) {
  panel.textContent = [
    p.mode+'  ·  '+(connected ? (recording?'● REC':'Эфир · RAM') : 'Нет связи'),
    p.fps ? 'Вывод '+fmt(p.fps)+' FPS   1% Low '+fmt(p.low) : 'Ожидание кадра',
    'Ниже '+minimumFPS+' FPS · '+(p.over??0)+' кадр.   Разброс p95 '+fmt(p.jitter)+' мс',
    'Кадр '+fmt(p.frame)+'   p95 '+fmt(p.p95)+' мс',
    'Движок · '+targetFPS+' FPS · бюджет '+fmt(1000/targetFPS)+' мс',
    'p95 CPU '+fmt(p.cpuP95)+'   GPU '+fmt(p.gpuP95)+' мс',
    'Wasm '+fmt(p.sim)+'   Рендер '+fmt(p.render)+' мс',
    'Вызовы '+(p.calls??'—')+'   △ '+(p.triangles??'—'),
    'F3 · Скрыть'+(local?'   F4 · '+(recording?'Сохранить':'Начать запись'):''),
    'F6 · Flight Recorder   F7 · Мини-панель'
  ].join('\n')
}

function capture(meter,trace,getMode){
  return {
    frame(now){
      meter.frame(now)
      trace.begin(now,Date.now(),getMode(),performance.memory?.usedJSHeapSize/1048576)
    },
    add(key,n,weight=1){
      meter.add(key,n,weight)
      if(key!=='gpu')trace.record(key,n*weight)
    },
    token:trace.token,
    count:trace.record
  }
}

export function monitor(memory) {
  const trace=frameTrace()
  flightButton(trace,local)
  function reset(){meter.reset(); trace.reset()}
  const meter = sampler(), panel = overlay(), mini=performanceOverlay()
  const transport=stream()
  let mode, recording=false, counts={}, lastPacket
  function mark(name) { performance.mark("SA · "+name);performance.clearMarks("SA · "+name);meter.event(name,Date.now()); trace.mark(name,Date.now(),performance.now()) }
  function scene(next) {
    if (!mode || next?.startsWith('Ангар') || mode.startsWith('Ангар')) reset()
    if (mode) flush()
    mode = next
    mark(next)
  }
  function flush(final=false,finish=false) {
    const sample = {...meter.take(mini.intervals),...trace.summary()}
    mini.update(sample)
    if (!mode || (!sample.events.length && !sample.frames && !sample.render && !sample.cpu)) return
    lastPacket = {...sample,...counts,...memory(),mode,at:Date.now(),heap:performance.memory?.usedJSHeapSize/1048576}
    transport.send(lastPacket,recording,final,finish)
    if (!panel.hidden) print(panel,lastPacket,recording,transport.connected)
  }
  function pause(name) { reset(); mark(name); flush(true) }
  bindMonitor(panel,pause,()=>flush(),()=>{
    if(recording)mark('Конец записи')
    flush(false,recording)
    recording=!recording
    transport.next()
    if(recording){
      mark('Начало записи')
      flush()
    }
  },()=>{
    reset()
    mark('Выход')
    flush(true,recording)
    recording=false
    transport.next()
  },()=>{if(lastPacket)print(panel,lastPacket,recording,transport.connected)})
  return {mark,scene,pause,...capture(meter,trace,()=>mode),draw(info){counts=info;trace.record('calls',info.calls);trace.record('triangles',info.triangles)}}
}

function bindMonitor(panel,pause,flush,toggle,exit,refresh){
  setInterval(flush,1000)
  addEventListener('pagehide',exit)
  document.addEventListener('visibilitychange',()=>pause(document.hidden?'Пауза вкладки':'Возврат'))
  addEventListener('keydown',e=>{
    if (!['F3','F4'].includes(e.code) || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    if(e.repeat)return
    if(e.code==='F3')panel.hidden=!panel.hidden
    else if(local){
      toggle()
      panel.hidden=false
    }
    refresh()
  })
}

function stream(){
  let id,seq=0,connected=false,lastRetry=0
  return {
    get connected(){return connected},
    next(){id=undefined;seq=0},
    send(packet,recording,final,finish){
      if(!local || (!recording && Date.now()<lastRetry))return
      id??=crypto.randomUUID()
      const body=JSON.stringify({...packet,id,seq:++seq,recording,finish})
      fetch(endpoint,{method:'POST',body,keepalive:final && body.length<16000,referrerPolicy:'no-referrer'})
        .then(r=>{connected=r.ok})
        .catch(()=>{connected=false;lastRetry=Date.now()+10000})
    }
  }
}
