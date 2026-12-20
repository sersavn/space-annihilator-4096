import init,{Trial} from './physics.js'

onmessage=async({data:{json,batch,shape,ccd}})=>{
  let trial
  try {
    await init()
    trial=new Trial(json,shape,batch,ccd)
    const ticks=batch?50+Math.ceil(2048/batch):180
    const types=trial.fleet_types()
    postMessage({types,ticks})
    for(let i=0;i<=ticks;i++) {
      const ms=i?trial.step():0
      const frames=new Float32Array(types.length*7)
      trial.poses(frames)
      postMessage({frames,ms},[frames.buffer])
    }
    postMessage({report:JSON.parse(trial.report())})
  }catch(e){postMessage({error:String(e)})}finally{trial?.free()}
}
