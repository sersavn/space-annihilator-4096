import { files, fleetWeights, profile, cellMass } from '../../game/ships/catalog.mjs'

// Use the game's mass and pivot, including the density of each module.
export function catalog(ships,spec) {
  return JSON.stringify(ships.map(data=>{
    const {mass,thrust,size,centerOfMass:pivot}=profile(data,spec)
    const cells=[]
    for(let i=0;i<data.parts.length;i+=5) {
      const [x,y,z,,id]=data.parts.slice(i,i+5)
      cells.push([[x,y,z],cellMass(data.modules[id],spec)])
    }
    return {mass,thrust,pivot,cells,weight:fleetWeights[size]}
  }))
}
export {files}
