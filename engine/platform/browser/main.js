import { steering } from '../input/steering.js'
import init, { Sortie } from 'engine'
import { files, profile, cabin } from '../../../game/ships/catalog.mjs'
import { thumbnail } from '../../presentation/rendering/model.js'
import { viewer } from '../../presentation/rendering/view.js'

const el = id => document.getElementById(id)
const fmt = n => n.toLocaleString('ru-RU',{maximumFractionDigits:2})
const keys = [...document.querySelectorAll('[data-key]')]
let view, ship, flight, last, animation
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
  ship = next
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
  flight.advance(last ? (now-last)/1000 : 0,axis('W','S'),axis('D','A'),axis('Q','E'))
  last = now
}

function frame() {
  advance(performance.now())
  const position = flight.position()
  const bank = view.move(position,flight.orientation())
  const values = [fmt(flight.speed())+' м/с',fmt(flight.target())+' м/с',
    fmt(bank)+'°', ...Array.from(position,n => fmt(n)+' м')]
  el('stats').querySelectorAll('dd').forEach((dd,i) => {dd.textContent = values[i]})
  animation = requestAnimationFrame(frame)
}

const steer = steering(el('scene'),el('hint'),(dx,dy) => {
  advance(performance.now())
  flight.steer(dx*.003,-dy*.003)
})

function toggle() {
  clearKeys()
  if (flight) {
    cancelAnimationFrame(animation)
    flight.free()
    flight = null
    choose(ship)
  } else {
    if (!el('level').hidden) inspect(false)
    const { seats, helm } = cabin(ship)
    flight = Sortie.with_seats(ship.mass,ship.thrust,seats,helm)
    el('mode').textContent = 'Пробный полёт'
    stats([['Скорость',''],['Задано',''],['Крен',''],['X',''],['Y',''],['Z','']])
    last = performance.now()
    animation = requestAnimationFrame(frame)
  }
  steer(!!flight)
  view.flight(!!flight)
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
  el('launch').onclick = toggle
  el('outer').onclick = () => inspect(false)
  el('slice').onclick = el('top').oninput = () => inspect(true)
  el('home').onclick = view.reset
  addEventListener('keydown', e => input(e.code,true))
  addEventListener('keyup', e => input(e.code,false))
  addEventListener('blur',clearKeys)
  document.addEventListener('visibilitychange',clearKeys)
  for (const button of keys) {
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

async function start() {
  view = viewer(el('scene'))
  const [spec, catalog] = await Promise.all([json('../game/ships/properties.json'),
    Promise.all(files.map(file => json('../assets/ships/'+file+'.json'))),init()])
  const ships = catalog.map(data => profile(data,spec))
  for (const item of ships) {
    const button = document.createElement('button')
    button.dataset.name = item.name
    button.append(thumbnail(item),item.size+' · '+item.name)
    button.onclick = () => choose(item)
    el('dock').append(button)
  }
  choose(ships[1])
  controls()
  el('launch').disabled = false
  el('status').textContent = ''
}
start().catch(error => {el('status').textContent = 'Ошибка загрузки · '+error.message})
