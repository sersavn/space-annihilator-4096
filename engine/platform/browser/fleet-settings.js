import { FleetPlan, Sortie } from 'engine'
import { cabin, fleetWeights } from '../../../game/ships/catalog.mjs'

const el=id=>document.getElementById(id)
export function fleetSettings(ships){
  const mode=el('pattern'), seed=el('seed')
  mode.onchange=()=>{el('axes').disabled=mode.value==='straight'}
  el('reroll').onclick=()=>{
    const value=crypto.getRandomValues(new Uint32Array(1))[0]
    seed.value=String(value===seed.valueAsNumber?(value+1)>>>0:value)
  }
  return (ship,count)=>{
    const hz=new URLSearchParams(location.search).get('physicsHz')
    const rate=hz===null?undefined:Number(hz)
    if(count===1){
      const {seats,helm}=cabin(ship)
      return {flight:Sortie.with_seats(ship.mass,ship.thrust,seats,helm,rate)}
    }
    if(!seed.checkValidity())throw Error('Введите целое число от 0 до 4294967295')
    const mixed=el('mixed').checked
    const models=mixed?ships:[ship]
    const axes=mode.value==='straight'?0:Number(el('lateral').checked)+2*Number(el('roll').checked)
    const plan=new FleetPlan()
    try{
      for(const model of models){
        const {seats,helm}=cabin(model)
        plan.add(model.mass,model.thrust,seats,helm,fleetWeights[model.size])
      }
    }catch(error){plan.free();throw error}
    const flight=plan.launch(models.indexOf(ship),count,rate,seed.valueAsNumber,mode.value,axes)
    const types=flight.fleet_types()
    const label=[mixed?'Микс':'Один тип',mode.selectedOptions[0].text,
      axes&1?'AD':'',axes&2?'QE':'','#'+seed.valueAsNumber].filter(Boolean).join(' ')
    return {flight,fleet:{models,types,label,frames:new Float32Array(types.length*7)}}
  }
}
