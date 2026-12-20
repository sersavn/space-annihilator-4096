import init,{Pilot} from './physics.js'

let pilot
onmessage=async({data})=>{
  try {
    if(data.json){
      await init()
      pilot=new Pilot(data.json,data.shape,data.count,data.selected,data.seed)
      postMessage({types:pilot.fleet_types()})
    }else{
      for(let i=0;i<data.steps;i++)pilot.fly(...data.input)
    }
    const frames=data.frames??new Float32Array(data.count*7)
    pilot.poses(frames)
    postMessage({frames,stats:pilot.telemetry()},[frames.buffer])
  }catch(error){postMessage({error:String(error)})}
}
