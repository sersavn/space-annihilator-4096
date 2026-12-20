import { fleetSettings, pilotLink } from './fleet-settings.js'
import { monitor } from './monitor.js'
import { steering } from '../input/steering.js'
import init, { interpolation_enabled } from 'engine'
import { files, profile, deckLayout } from '../../../game/ships/catalog.mjs'
import { thumbnail } from '../../presentation/rendering/model.js'
import { viewer } from '../../presentation/rendering/view.js'

const el = id => document.getElementById(id)
const formatter = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2})
const fmt = n => formatter.format(n)
const keys = [...document.querySelectorAll('[data-key]')]
let view, ship, flight, last, animation, inside = false
let fleet, launch, memory
const meter = monitor(()=>({wasmBytes:memory?.buffer.byteLength,worldBytes:flight?.world_bytes()}))
let interpolate
const cockpit = new Float64Array(14)
const external = cockpit.subarray(0,7)
const position = cockpit.subarray(0,3)
const attitude = cockpit.subarray(3,7)
const eyes = cockpit.subarray(7)
const timings = new Float64Array(4)
const pressed = new Set()

function stats(rows) {
  el('stats').replaceChildren(...rows.flatMap(([label,value]) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd')
    dt.textContent = label
    dd.textContent = value
    return [dt,dd]
  }))
}

function inspect(cut) {
  el('level').hidden = !cut
  el('outer').setAttribute('aria-pressed',!cut)
  el('slice').setAttribute('aria-pressed',cut)
  el('layer').value = el('top').value
  view.select(ship,cut ? +el('top').value : Infinity)
}

function choose(next) {
  meter.scene('Ангар · '+next.name)
  ship = next
  el('board').hidden = false
  const {name,size,width,length,height,mass,thrust,data} = ship
  el('name').textContent = name
  el('size').textContent = size
  el('mode').textContent = 'Ангар'
  stats([['Длина',fmt(length)+' м'],['Ширина',fmt(width)+' м'],['Высота',fmt(height)+' м'],
    ['Масса',fmt(mass/1000)+' т'],['Тяга',fmt(thrust/1000)+' кН'],['Ускорение',fmt(thrust/mass)+' м/с²']])
  Object.assign(el('top'),{min:data.bounds[1],max:data.bounds[4]-1,value:data.start[1]+1})
  for (const button of el('dock').children) button.setAttribute('aria-pressed',button.dataset.name === name)
  inspect(false)
}

function advance(now) {
  if (!flight) return
  const axis = (a,b) => Number(pressed.has('Key'+a))-Number(pressed.has('Key'+b))
  const start = performance.now()
  flight.profile_step(last ? (now-last)/1000 : 0,axis('W','S'),axis('D','A'),axis('Q','E'),timings)
  if (timings[2]) meter.add('physics',timings[0]/timings[2],timings[2])
  if (timings[3]) meter.add('collision',timings[1]/timings[3],timings[3])
  meter.add('sim',performance.now()-start)
  last = now
}

function frame() {
  const start = performance.now()
  meter.frame(start)
  advance(start)
  flight.render_frame(interpolate,inside ? cockpit : external)
  const hidden=document.body.classList.contains('hide-ui')
  const interior = inside ? {eyes,hidden,walking:flight.on_foot(),open:flight.doors(),
    speed:flight.speed(),target:flight.target()} : null
  if(fleet) flight.fleet_frames(interpolate,fleet.frames)
  const bank = view.move(position,attitude,interior,fleet?.frames,hidden)
  proximity()
  const values = [fmt(flight.speed())+' м/с',fmt(flight.target())+' м/с',
    fmt(bank)+'°', ...Array.from(position,n => fmt(n)+' м')]
  el('stats').querySelectorAll('dd').forEach((dd,i) => {if(dd.textContent!==values[i]) dd.textContent = values[i]})
  meter.add('cpu',performance.now()-start)
  animation = requestAnimationFrame(frame)
}

let lastTurn = -Infinity
const steer = steering(el('scene'),el('hint'),(dx,dy) => {
  const now = performance.now()
  advance(now)
  if (now-lastTurn>500) meter.mark(flight.on_foot()?'Поворот головы':'Поворот корабля')
  lastTurn = now
  meter.count('dx',dx)
  meter.count('dy',dy)
  flight.steer(dx*.003,-dy*.003)
})

function label(id,text) {
  if (el(id).textContent !== text) el(id).textContent = text
}

function proximity() {
  label('door',flight.door_open() ? 'R · Закрыть дверь' : 'R · Открыть дверь')
  for (const [id,up] of [['up',true],['down',false]]) {
    const hide = !flight.lift(up,false)
    if (el(id).hidden !== hide) el(id).hidden = hide
  }
  const hideSeat = flight.on_foot() && !flight.near_helm()
  const hideDoor = !flight.can_toggle_door()
  if (el('seat').hidden !== hideSeat) el('seat').hidden = hideSeat
  if (el('door').hidden !== hideDoor) el('door').hidden = hideDoor
}

function fleetLabel(){
  return fleet ? 'Флот '+(fleet.types.length+1)+' · ' : ''
}

function prompts() {
  const walking = flight.on_foot()
  label('mode',fleetLabel()+(walking ? 'На палубе' : 'За штурвалом'))
  label('seat',walking ? 'F · Сесть за штурвал' : 'F · Встать')
  label('camera',inside ? 'V · Вид сзади' : 'V · От первого лица')
  proximity()
  for (const key of keys) {
    const code = key.dataset.key
    if (['KeyQ','KeyE'].includes(code)) key.hidden = walking
    if (code === 'KeyW') key.textContent = walking ? 'W ↑' : 'W +'
    if (code === 'KeyS') key.textContent = walking ? 'S ↓' : 'S −'
  }
}

function action(code) {
  if (!flight) return
  advance(performance.now())
  if (code === 'KeyT' || code === 'KeyG') {
    const up = code === 'KeyT'
    if (flight.lift(up,true)) meter.mark(up?'Лифт вверх':'Лифт вниз')
    proximity()
    return
  }
  if (code === 'KeyV') inside = !inside
  if (code === 'KeyR' && flight.can_toggle_door()) {
    flight.toggle_door()
    meter.mark(flight.door_open()?'Дверь открыта':'Дверь закрыта')
  }
  if (code === 'KeyF' && flight.toggle_helm()) {
    clearKeys()
    last = performance.now()
    if (flight.on_foot()) inside = true
  }
  prompts()
  if (code !== 'KeyR') flightScene()
}

function flightScene() {
  meter.scene(fleetLabel()+ship.name+' · '+(flight.on_foot()?'Палуба':'Штурвал')+' · '+(inside?'1-е лицо':'Сзади')+(fleet?' · '+fleet.label+' · LOD '+fleet.lod.metres.join('/') :''))
}

function toggle(board = false,count=1) {
  const start = performance.now()
  let layout
  inside = board
  clearKeys()
  if (flight) {
    cancelAnimationFrame(animation)
    for (const key of keys) {
      key.hidden = false
      key.textContent = key.dataset.label
    }
    flight.free()
    fleet = null
    flight = null
    choose(ship)
  } else {
    if (!el('level').hidden) inspect(false)
    try {
      const session = launch(ship,count)
      flight=session.flight
      fleet=session.fleet
    } catch (error) {
      el('mode').textContent = String(error)
      return
    }
    el('mode').textContent = 'Пробный полёт'
    el('board').hidden = true
    layout = deckLayout(ship)
    flight.install_deck(layout.cells)
    if (board) flight.toggle_helm()
    prompts()
    stats([['Скорость',''],['Задано',''],['Крен',''],['X',''],['Y',''],['Z','']])
  }
  steer(!!flight)
  view.flight(!!flight,layout,fleet)
  el("formation").hidden=!!flight
  el("lod").hidden=!!flight && !fleet
  if (flight) {
    flightScene()
    last = performance.now()
    meter.mark('Подготовка · '+Math.round(last-start)+' мс')
    animation = requestAnimationFrame(frame)
  }
  el('aboard').hidden = !layout
  el('toolbar').hidden = !!flight
  el('dock').hidden = el('outer').hidden = el('slice').hidden = !!flight
  el('keys').hidden = !flight
  el('launch').textContent = flight ? '← Вернуться в ангар' : 'Начать полёт →'
}

function input(code,active) {
  const button = keys.find(b => b.dataset.key === code)
  if (!button || !flight) return
  if (active === pressed.has(code)) return
  advance(performance.now())
  meter.mark((active?(flight.on_foot()?'Шаг ':'Управление '):'Отпущена ')+code.slice(3))
  if (active) pressed.add(code)
  else pressed.delete(code)
  button.setAttribute('aria-pressed',active)
}

function clearKeys() {
  pressed.clear()
  for (const button of keys) button.setAttribute('aria-pressed',false)
  last = 0
}

function controls() {
  el('launch').onclick = () => toggle()
  el('fleet').onclick = () => toggle(false,Number(el('count').value))
  el('board').onclick = () => toggle(true)
  el('seat').onclick = () => action('KeyF')
  el('up').onclick = () => action('KeyT')
  el('down').onclick = () => action('KeyG')
  el('door').onclick = () => action('KeyR')
  el('camera').onclick = () => action('KeyV')
  el('outer').onclick = () => inspect(false)
  el('slice').onclick = el('top').oninput = () => inspect(true)
  el('home').onclick = view.reset
  addEventListener('keydown', e => {
    if (el('detail').open || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
    if (['KeyF','KeyR','KeyV','KeyT','KeyG'].includes(e.code)) action(e.code)
    else input(e.code,true)
  })
  addEventListener('keyup', e => input(e.code,false))
  addEventListener('blur',clearKeys)
  document.addEventListener('visibilitychange',clearKeys)
  for (const button of keys) {
    button.dataset.label = button.textContent
    button.onpointerdown = e => {
      button.setPointerCapture(e.pointerId)
      input(button.dataset.key,true)
    }
    button.onlostpointercapture = () => input(button.dataset.key,false)
  }
}

async function json(path) {
  const response = await fetch(path)
  if (!response.ok) throw Error(path+' · '+response.status)
  return response.json()
}

async function settings() {
  const override = new URLSearchParams(location.search).get('interpolation')
  if (override === '0' || override === '1') return override === '1'
  const response = await fetch('../config/client.toml',{cache:'no-cache'})
  if (!response.ok) throw Error('client.toml · '+response.status)
  return interpolation_enabled(await response.text())
}

async function start() {
  view = viewer(el('scene'),meter)
  const [spec, catalog, wasm] = await Promise.all([json('../game/ships/properties.json'),
    Promise.all(files.map(file => json('../assets/ships/'+file+'.json'))),init()])
  memory = wasm.memory
  interpolate = await settings()
  const ships = catalog.map(data => profile(data,spec))
  launch=fleetSettings(ships,()=>{if(fleet)flightScene()})
  for (const item of ships) {
    const button = document.createElement('button')
    button.dataset.name = item.name
    button.append(thumbnail(item),item.size+' · '+item.name)
    button.onclick = () => choose(item)
    el('dock').append(button)
  }
  pilotLink(()=>ships.indexOf(ship))
  choose(ships[1])
  controls()
  el('fleet').disabled = el('launch').disabled = false
  el('status').textContent = ''
}
start().catch(error => {
  const retry = document.createElement('button')
  retry.textContent = 'Повторить'
  retry.onclick = () => location.reload()
  el('toolbar').hidden = el('hint').hidden = true
  el('status').replaceChildren(error.message,retry)
})
