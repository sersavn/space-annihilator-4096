// The manual slot is independent of the F4 aggregate session.
export function flightButton(trace,local){
  const button=createButton()
  let active=false,token,queue=Promise.resolve(),timer
  function show(note=''){
    clearTimeout(timer)
    button.setAttribute('aria-pressed',String(active))
    button.style.color=active?'#ffb28d':'#89f4de'
    button.textContent=note||(active?'● REC · F6 Стоп':'F6 · Flight Recorder')
    if(note)timer=setTimeout(()=>show(),3500)
  }
  function store(clip,start){
    const id=token
    queue=queue.then(async()=>{
      if(local){
        const response=await fetch('http://127.0.0.1:4187/flight',{
          method:'POST',body:JSON.stringify({id,start,clip}),referrerPolicy:'no-referrer'
        })
        if(!response.ok)throw Error('Flight save failed')
      }else if(start)localStorage.removeItem('flight-recorder')
      else if(clip)localStorage.setItem('flight-recorder',JSON.stringify(clip))
      if(id===token && !start)show(clip?'✓ F6 · Сохранено '+(clip.duration/1000).toFixed(1)+' с':'F6 · Нет кадров')
    }).catch(()=>{
      if(id!==token)return
      if(clip)download(clip)
      show(clip?'Панель недоступна · экспорт JSON':'Нет связи с панелью')
    })
  }
  function toggle(){
    active=!active
    const now=performance.now()
    if(active){
      token=crypto.randomUUID()
      trace.start(now)
      show()
      store(null,true)
    }else{
      show('F6 · Сохранение…')
      store(trace.stop(now),false)
    }
  }
  show(); button.onclick=toggle
  addEventListener('keydown',e=>{
    if(e.code!=='F6'||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return
    e.preventDefault()
    if(!e.repeat)toggle()
  })
}

function createButton(){
  const button=document.createElement('button')
  button.id='flight-recorder'
  button.style.cssText='position:fixed;right:10px;top:76px;z-index:100;background:#0b2030;color:#89f4de;border:1px solid #46716f;border-radius:6px;font:12px system-ui;padding:6px 10px;cursor:pointer'
  button.title='F6 · Записать до трёх последних секунд. Новая запись заменит предыдущую.'
  const header=document.querySelector('#dashboards')
  if(header)header.append(button)
  else document.body.append(button)
  return button
}

function download(clip){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(clip)],{type:'application/json'}))
  a.download='flight-recorder.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
