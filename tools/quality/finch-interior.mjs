// Exercise the actual browser ABI and intact Finch blueprint on a fresh build.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync, existsSync, mkdtempSync, rmSync, mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {files, profile, cabin, deckLayout, fleetWeights} from '../../game/ships/catalog.mjs'

const json = path => JSON.parse(readFileSync(path,'utf8'))
const ship = profile(json('assets/ships/finch.json'),json('game/ships/properties.json'))
const {seats,helm} = cabin(ship)
const {cells,door,glass} = deckLayout(ship)
assert.equal(door.length,16*5)
assert.ok(glass.length > 0)

function worlds(WorldProbe){
  assert.throws(()=>new WorldProbe(0))
  assert.equal(ship.mass,51375)
  assert.equal(ship.thrust,486000)
  for(const count of [2,16,64,256,1024,4096]){
    const trial=new WorldProbe(count)
    const bytes=trial.storage_bytes()
    for(let i=0;i<120;i++)trial.step()
    const times=[]
    for(let i=0;i<600;i++){
      const start=performance.now()
      trial.step()
      times.push(performance.now()-start)
    }
    assert.ok(trial.verify(720))
    assert.equal(trial.storage_bytes(),bytes)
    times.sort((a,b)=>a-b)
    console.log('world3d',count,times[299],times[569],times[593],bytes)
    trial.free()
  }
}

function checkMixed(FleetPlan) {
  const plan=new FleetPlan()
  const weights={XS:0,S:0,M:0}, models=[]
  for(const file of files){
    const model=profile(json('assets/ships/'+file+'.json'),json('game/ships/properties.json'))
    const {seats,helm}=cabin(model)
    models.push(model)
    weights[model.size]+=fleetWeights[model.size]
    plan.add(model.mass,model.thrust,seats,helm,fleetWeights[model.size])
  }
  assert.deepEqual(weights,{XS:4,S:4,M:2})
  const s=plan.launch(1,4096,60,4096,'drift',3)
  const before=s.world_bytes()
  for(const [id,{data,centerOfMass}] of models.entries()){
    assert.equal(s.install_hull(id,data.parts,centerOfMass),data.parts.length/5)
  }
  const bytes=s.world_bytes()-before
  assert.ok(bytes>0 && bytes<1024*1024)
  console.log("Shared intact hull bytes",bytes)
  s.install_deck(cells)
  const types=s.fleet_types()
  assert.equal(types.length,4095)
  assert.equal(new Set(types).size,8)
  assert.ok(types.every(i=>i<files.length))
  const poses=new Float32Array(4095*7)
  s.advance(1,0,0,0)
  s.fleet_frames(true,poses)
  assert.ok(poses.every(Number.isFinite))
  assert.ok(poses.some((v,i)=>i%7===5 && Math.abs(v)>0.01))
  assert.ok(s.toggle_helm())
  s.free()
}

function checkFrames(Sortie) {
  const s = Sortie.with_seats(ship.mass,ship.thrust,seats,helm)
  s.install_deck(cells)
  const frame = new Float64Array(14), rear = new Float64Array(7)
  s.advance(.075,1,0,1)
  s.render_frame(false,frame)
  assert.deepEqual([...frame],[...s.position(),...s.orientation(),...s.eyes()])
  s.render_frame(true,frame)
  s.render_frame(true,rear)
  assert.deepEqual(rear,frame.slice(0,7))
  assert.ok(frame[2]>s.position()[2])
  assert.ok(Math.abs(frame[5]-frame[12])<1e-10)
  assert.ok(s.toggle_helm())
  s.advance(.1,1,0,0)
  s.render_frame(true,frame)
  assert.ok(Math.abs(frame[9]-s.eyes()[2]-.015)<1e-9)
  s.steer(.3,.1)
  s.render_frame(true,frame)
  assert.deepEqual(frame.slice(10),s.eyes().slice(3))
  assert.ok(s.toggle_helm())
  s.render_frame(true,frame)
  assert.ok(Math.abs(frame[9]-s.eyes()[2])<1e-10)
  s.free()
}

function checkRates(Sortie) {
  const launch = hz => Sortie.with_seats(ship.mass,ship.thrust,seats,helm,hz)
  for (const hz of [0,29,60.5,241,NaN,Infinity]) assert.throws(()=>launch(hz))
  for (const hz of [undefined,30,60,75,120,150,240]) {
    const s = launch(hz)
    const ticks = new Float64Array(4)
    s.install_deck(cells)
    s.profile_step(1,1,0,1,ticks)
    assert.equal(ticks[2],hz ?? 60)
    assert.ok(Math.abs(s.speed()-ship.thrust/ship.mass)<1e-9)
    assert.ok(Math.abs(s.position()[2]+s.speed()/2)<1e-9)
    assert.ok(Math.abs(s.orientation()[2]-Math.SQRT1_2)<1e-9)
    assert.ok(s.toggle_helm())
    const start = s.anchor()[2]
    s.profile_step(.4,1,0,0,ticks)
    assert.equal(ticks[3],(hz ?? 60)*.4)
    assert.ok(Math.abs(start-s.anchor()[2]-.72)<1e-9)
    s.advance(1,1,0,0)
    assert.ok(start-s.anchor()[2]<=1.45,'glass blocks travel')
    s.free()
  }
  console.log('PASS fixed rates · ship, roll, deck and glass')
}

function route(Sortie,fps) {
  const s = Sortie.with_seats(ship.mass,ship.thrust,seats,helm)
  assert.throws(()=>s.install_deck([0,1]))
  s.install_deck(cells)
  const start = s.anchor()
  const travel = (seconds,forward,side=0) => {
    const ns = i => Math.round(i*1e9/fps)
    for(let i=0;i<seconds*fps;i++) s.advance((ns(i+1)-ns(i))/1e9,forward,side,0)
  }
  s.advance(1,1,0,1)
  const speed = s.speed(), attitude = s.orientation(), eye = s.eyes()
  assert.ok(s.toggle_helm())
  assert.ok(s.on_foot())
  assert.notDeepEqual(s.eyes(),eye)
  s.toggle_door()
  assert.ok(!s.door_open())
  s.steer(Math.PI,0.8)
  travel(1,1)
  const dz = () => s.anchor()[2] - start[2]
  assert.ok(dz() > .90 && dz() <= .94,'stopped before closed door')
  assert.ok(!s.toggle_helm())
  s.toggle_door()
  assert.ok(s.door_open())
  s.advance(.3,1,0,0)
  s.toggle_door()
  assert.ok(s.door_open(),'cannot close on captain')
  travel(2,1)
  assert.ok(dz() > 3.40 && dz() <= 3.45,'engine blocks passage')
  travel(1,-1)
  travel(1,-1)
  assert.ok(s.near_helm())
  assert.ok(s.toggle_helm())
  assert.equal(s.speed(),speed)
  assert.deepEqual(s.orientation(),attitude)
  assert.deepEqual(s.eyes(),eye)
  assert.ok(s.toggle_helm())
  travel(1,1)
  const front = dz()
  assert.ok(front >= -1.44 && front < -1.4,'glass stops movement')
  travel(1,1,1)
  assert.ok(s.anchor()[0] > start[0]+.4,'slide along glass')
  assert.equal(s.speed(),speed)
  s.free()
  console.log('PASS Finch · deck, door, glass, helm and inertia',fps)
}

function roundTrip(Sortie,file) {
  const model=profile(json('assets/ships/'+file+'.json'),json('game/ships/properties.json'))
  const {seats,helm}=cabin(model)
  const layout=deckLayout(model)
  const s=Sortie.with_seats(model.mass,model.thrust,seats,helm)
  const empty=s.world_bytes()
  s.install_deck(layout.cells)
  const loaded=s.world_bytes()
  assert.ok(loaded>empty)
  s.advance(.5,1,0,1)
  const speed=s.speed(), eyes=s.eyes(), origin=s.anchor()
  assert.ok(s.toggle_helm())
  if(file==='XS') s.advance(.14,0,-1,0)
  for(let i=0;i<100;i++){
    if(s.can_toggle_door()&&!s.door_open()){
      const mask=s.doors()
      s.toggle_door()
      assert.equal((s.doors() & mask),mask)
      assert.equal((s.doors()^mask).toString(2).replaceAll('0',''),'1')
    }
    s.lift(false,true)
    s.advance(.1,-1,0,0)
  }
  const lowest=Math.min(...Object.keys(model.data.rooms).map(k=>Number(k.split(',')[1])))
  assert.ok(Math.abs(s.anchor()[1]+model.centerOfMass[1]-lowest/2)<1e-6,file+' lower deck')
  assert.ok(s.doors() && s.anchor()[2]-origin[2]>2,file+' bulkhead')
  for(let i=0;i<140&&!s.near_helm();i++){
    s.lift(true,true)
    s.advance(.1,1,0,0)
  }
  assert.ok(s.toggle_helm(),file+' helm')
  assert.deepEqual(s.eyes(),eyes)
  assert.equal(s.speed(),speed)
  assert.equal(s.world_bytes(),loaded)
  s.free()
  console.log('PASS interior route',file)
}

function benchmark(Sortie,walking){
  const s=Sortie.with_seats(ship.mass,ship.thrust,seats,helm)
  s.install_deck(cells)
  if(walking) s.toggle_helm()
  const samples=[]
  for(let run=0;run<35;run++){
    const start=performance.now()
    for(let i=0;i<20;i++){
      s.advance(.5,1,0,walking?0:1)
      s.advance(.5,-1,0,walking?0:-1)
    }
    if(run>=5) samples.push((performance.now()-start)*1000/1200)
  }
  s.free()
  samples.sort((a,b)=>a-b)
  console.log('deck',walking?'Палуба':'Полёт',samples[15],samples[28])
}

const dir = resolve(process.env.CARGO_TARGET_DIR || 'target')
mkdirSync(dir,{recursive:true})
const out = mkdtempSync(dir+'/finch-interior-')
try {
  const bindgen = process.env.WASM_BINDGEN || (existsSync('target/setup/wasm-bindgen') ? 'target/setup/wasm-bindgen' : 'wasm-bindgen')
  execFileSync('sh',['web/build.sh'],{env:{...process.env,WEB_DIST:out,WASM_BINDGEN:bindgen},stdio:'inherit'})
  const source = readFileSync(out+'/engine.js').toString('base64')
  const {initSync,Sortie,FleetPlan,WorldProbe,interpolation_enabled} = await import('data:text/javascript;base64,'+source)
  initSync({module:readFileSync(out+'/engine_bg.wasm')})
  assert.equal(typeof interpolation_enabled(readFileSync(out+'/config/client.toml','utf8')),'boolean')
  for (const flag of [false,true]) assert.equal(interpolation_enabled('[graphics]\ninterpolation = '+flag),flag)
  assert.throws(()=>interpolation_enabled('[graphics]\ninterpolation = 0'))
  checkMixed(FleetPlan)
  checkFrames(Sortie)
  checkRates(Sortie)
  for (const fps of [15,30,60,144]) route(Sortie,fps)
  for(const file of files) roundTrip(Sortie,file)
  benchmark(Sortie,false)
  benchmark(Sortie,true)
  worlds(WorldProbe)
} finally {
  rmSync(out,{recursive:true,force:true})
}
