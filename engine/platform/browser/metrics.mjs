import {recorder} from './stutter.mjs'
export const targetFPS=75, minimumFPS=60
const deadline=1000/minimumFPS
function pacing(sorted) {
  if(sorted.length<10)return {}
  // Observed callback cadence, including any sustained application bottleneck.
  const period=sorted[Math.floor(sorted.length/2)]
  const errors=sorted.map(n=>Math.abs(n-period)).sort((a,b)=>a-b)
  const jitter=errors[Math.ceil(sorted.length*.95)-1]
  const missed=sorted.reduce((sum,n)=>sum+Math.max(0,Math.round(n/period)-1),0)
  return {period,jitter,missed}
}

function workSummary(frames) {
  const result={}
  for(const key of ['cpu','gpu']){
    const values=frames.map(f=>f[key]).filter(Number.isFinite).sort((a,b)=>a-b)
    result[key+'Samples']=values.length
    if(values.length)result[key+'P95']=values[Math.ceil(values.length*.95)-1]
  }
  return result
}

// Intervals between game frames, independent of GPU completion and CPU work.
export function distribution(intervals) {
  if (!intervals.length) return {}
  const sorted = [...intervals].sort((a,b) => a-b)
  const mean = list => list.reduce((sum,n) => sum+n,0) / list.length
  const frame = mean(sorted)
  return {
    ...pacing(sorted),
    fps:1000/frame, frame, low:1000/mean(sorted.slice(-Math.ceil(sorted.length/100))),
    p95:sorted[Math.ceil(sorted.length*.95)-1], max:sorted.at(-1),
    targetFPS, minimumFPS, withinTarget:sorted.filter(ms=>ms<=1000/targetFPS).length,
    over:sorted.filter(ms=>ms>deadline).length, frames:sorted.length
  }
}

export function sampler() {
  let windowSize=0, worst=0, lowPointOne
  let last, intervals = [], work = {}, events = []
  function add(key,n,weight=1) {
    if (!Number.isFinite(n)) return
    const item = work[key] ??= {total:0,n:0}
    item.total += n*weight
    item.n+=weight
  }
  function frame(now) {
    if (now > last) {
      intervals.push(now-last)
      worst=Math.max(worst,now-last)
      if(++windowSize===1000){
        lowPointOne=1000/worst
        windowSize=worst=0
      }
    }
    last = now
  }
  function event(name,at) {
    events.push({name,at})
    if (events.length>32) events.shift()
  }
  function take(onIntervals) {
    const data = {...distribution(intervals),events}
    onIntervals?.(intervals)
    if(intervals.length && lowPointOne)data.lowPointOne=lowPointOne
    for (const [key,item] of Object.entries(work)) data[key] = item.total/item.n
    intervals = []
    work = {}
    events = []
    return data
  }
  return {add,frame,event,take,reset:()=>{last=lowPointOne=undefined;windowSize=worst=0}}
}

// An interval belongs to the work submitted at its START. Keep the object alive
// across flushes so delayed GPU queries can update only the matching frame.
export function frameTrace() {
  let clips, armedAt
  function start(now){
    clips=recorder()
    armedAt=now
  }
  function stop(now){
    const clip=clips?.snapshot(now)??null
    clips=undefined
    return clip
  }
  let current, completed=[], worst=[], bins=[0,0,0]
  const log=dropLog()
  function begin(now,at,mode,heap) {
    if(current && now>current.start){
      current.ms=now-current.start
      current.heap=heap
      if(Number.isFinite(heap)&&Number.isFinite(current.initialHeap))current.heapDelta=heap-current.initialHeap
      completed.push(current)
      if(clips && current.start>=armedAt)clips.push(current)
    }
    if(current && now-current.start>deadline){
      const ms=now-current.start
      log.add(current)
      bins[ms>50?2:ms>25?1:0]++
      keepWorst(worst,current)
    }
    current={start:now,at,mode,initialHeap:heap,action:log.recent(at)}
  }
  function record(key,value){
    if(current && Number.isFinite(value)) current[key]=(current[key]??0)+value
  }
  function take(){
    const spikes=worst.map(roundSpike)
    const data={spikes,bins,drops:log.take(),...workSummary(completed)}
    completed=[]
    worst=[]
    bins=[0,0,0]
    return data
  }
  return {begin,record,summary:take,take:()=>({...take(),clips:clips?.take()??[]}),start,stop,token:()=>current,
    mark(name,at,now=at){
      clips?.mark(name,now)
      log.mark(name,at)
      if(current)current.action=name
    },
    reset(){clips?.reset();current=undefined;log.reset()}}
}

// Keep contextual input across packet boundaries, independently of F6.
function dropLog(){
  let actions=[],drops=[]
  return {
    mark(name,at){
      actions.push({name,at})
      if(actions.length>12)actions.shift()
    },
    recent(at){
      const last=actions.at(-1)
      return last && at-last.at<1000 ? last.name : undefined
    },
    add(frame){
      drops.push({frame,
        actions:actions.filter(e=>e.at>=frame.at-1000 && e.at<=frame.at+frame.ms+1)})
    },
    take(){
      const batch=drops.map(({frame,actions})=>{
        const {at,ms,mode,cpu,gpu,shaders,buffers,uploads,heapDelta}=frame
        return {at,ms:Math.round(ms*10000)/10000,mode,actions,cpu,gpu,shaders,buffers,uploads,heapDelta}
      })
      drops=[]
      return batch
    },
    reset(){actions=[]}
  }
}

function roundSpike({initialHeap,...frame}){
  return Object.fromEntries(Object.entries(frame).map(([key,n])=>
    [key,typeof n==='number'?Math.round(n*10000)/10000:n]))
}

function keepWorst(worst,frame){
  if(worst.length===8 && frame.ms<=worst.at(-1).ms)return
  worst.push(frame)
  worst.sort((a,b)=>b.ms-a.ms)
  if(worst.length>8)worst.pop()
}
