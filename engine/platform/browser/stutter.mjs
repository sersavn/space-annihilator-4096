// Actual frame objects stay in the ring until export so asynchronous GPU results
// are attached to their original submission. The first slow interval is time zero.
const keys=['ms','cpu','gpu','render','sim','physics','collision','heap','calls','buffers','uploads','shaders','dx','dy','triangles']
const round=n=>Number.isFinite(n)?Math.round(n*1000)/1000:null

function pack(clip){
  const {at,start,baseline,mode,frames,events}=clip
  const modes=[...new Set(frames.map(f=>f.mode))]
  const samples=frames.map(f=>[round(f.start-start),modes.indexOf(f.mode),...keys.map(k=>round(f[k]))])
  const actions=events.map(e=>[round(e.time-start),e.name])
  return {at,mode,baseline:round(baseline),keys,modes,samples,actions}
}

export function recorder(){
  const ring=new Array(1024)
  let cursor=0,size=0,events=[],pending,ready=[],average,armed=true,stable=0
  function finish(){
    if(pending)ready=[pack(pending)]
    pending=undefined
  }
  function trigger(f){
    const frames=[]
    for(let n=size;n>0;n--){
      const prev=ring[(cursor-n+ring.length)%ring.length]
      if(prev.start+prev.ms>=f.start-1000)frames.push(prev)
    }
    pending={at:f.at,start:f.start,end:f.start+f.ms+500,mode:f.mode,baseline:average,
      frames,events:events.filter(e=>e.time>=f.start-1000)}
    armed=false
    stable=0
  }
  function push(f){
    const slow=f.ms>25 || (average!=null && f.ms>Math.max(12,average*1.6))
    if(slow && armed && !pending) trigger(f)
    if(pending){
      pending.frames.push(f)
      if(f.start+f.ms>=pending.end)finish()
    }
    if(!slow){if(++stable>=5) armed=true}
    else stable=0
    average=average==null?Math.min(f.ms,1000/60):average*.92+Math.min(f.ms,average*1.5)*.08
    ring[cursor]=f
    cursor=(cursor+1)%ring.length
    size=Math.min(size+1,ring.length)
    while(size && ring[(cursor-size+ring.length)%ring.length].start<f.start-3000)size--
  }
  function mark(name,time){
    const e={name,time}
    events.push(e)
    if(events.length>128)events.shift()
    if(pending && pending.events.length<128)pending.events.push(e)
  }
  function reset(){
    finish()
    cursor=size=stable=0
    events=[]
    average=undefined
    armed=true
  }
  return {push,mark,reset,snapshot:now=>snapshot(now,ring,cursor,size,events),take(){return ready.splice(0,1)}}
}

function snapshot(now,ring,cursor,size,events){
    const frames=[]
    for(let n=size;n>0;n--){
      const f=ring[(cursor-n+ring.length)%ring.length]
      if(f.start>=now-3000)frames.push(f)
    }
    if(!frames.length)return null
    const peak=frames.reduce((a,b)=>a.ms>=b.ms?a:b)
    const actions=events.filter(e=>e.time>=frames[0].start && e.time<=now)
    return {...pack({...peak,frames,events:actions}),manual:true,duration:round(now-frames[0].start)}
  }
