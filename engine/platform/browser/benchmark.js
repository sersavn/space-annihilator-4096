import init,{Sortie} from 'engine'
import {profile,cabin,deckLayout} from '../../../game/ships/catalog.mjs'
import {viewer} from '../../presentation/rendering/view.js'

const score=document.getElementById('score'),info=document.getElementById('info')
const batchSize=8
let interrupted=document.hidden
document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupted=true})

async function json(path){
  const response=await fetch(path)
  if(!response.ok)throw Error(path+' · '+response.status)
  return response.json()
}

function scenario(ship,view,flight){
  const deck=deckLayout(ship)
  flight.install_deck(deck.cells)
  view.select(ship)
  view.flight(true,deck)
  const frame=new Float64Array(14)
  const centre=frame.subarray(0,3),orientation=frame.subarray(3,7)
  const interior={eyes:frame.subarray(7),walking:false,open:0,speed:0,target:0}
  flight.advance(1,1,0,0)
  let index=0
  return ()=>{
    // Exactly one 60 Hz tick per image, with nanosecond rounding distributed across ticks.
    const ns=i=>Math.ceil(i*1e9/60)
    const seconds=(ns(index+1)-ns(index))/1e9
    flight.steer(.005,0)
    flight.advance(seconds,0,0,1)
    index++
    flight.render_frame(true,frame)
    interior.speed=flight.speed()
    interior.target=flight.target()
    view.move(centre,orientation,interior)
  }
}

async function measure(draw,target){
  const channel=new MessageChannel()
  const yieldTask=()=>new Promise(resolve=>{
    channel.port1.onmessage=()=>resolve()
    channel.port2.postMessage(0)
  })
  const batch=()=>{
    for(let i=0;i<batchSize;i++)draw()
    target.drain()
  }
  try{
    score.textContent='Прогрев…'
    await yieldTask()
    batch()
    const start=performance.now()
    let count=0,elapsed=0
    do{
      await yieldTask()
      if(interrupted)throw Error('Вкладка была скрыта. Повторите тест.')
      batch()
      count+=batchSize
      elapsed=performance.now()-start
      score.textContent='Измерение · '+count+' кадров'
    }while(elapsed<3000 || count<32)
    return {count,elapsed}
  }finally{
    channel.port1.close()
    channel.port2.close()
  }
}

async function run(){
  const [data,spec]=await Promise.all([json('../assets/ships/meridian.json'),
    json('../game/ships/properties.json'),init()])
  const ship=profile(data,spec),{seats,helm}=cabin(ship)
  const view=viewer(document.createElement('canvas'),null)
  const target=view.offscreen(1280,720)
  const flight=Sortie.with_seats(ship.mass,ship.thrust,seats,helm,60)
  try{
    const {count,elapsed}=await measure(scenario(ship,view,flight),target)
    score.textContent=(1000*count/elapsed).toFixed(1)+' кадров/с · вне экрана'
    info.textContent='Meridian · 1280 × 720 · MSAA ×'+target.samples+' · '+count+' кадров за '+
      (elapsed/1000).toFixed(2)+' с · '+(elapsed/count).toFixed(2)+' мс/кадр. '+
      'Один тик на кадр, ожидание GPU каждые '+batchSize+' кадров. Прогрев исключён. '+target.device
  }finally{
    flight.free()
    target.dispose()
  }
}
run().catch(error=>{score.textContent='Тест остановлен';info.textContent=String(error)})
