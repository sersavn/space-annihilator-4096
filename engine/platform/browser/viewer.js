import { monitor } from './monitor.js'
import { bindStick } from '../input/helm.js'
import init, { Fleet } from 'engine'

const status = document.querySelector('#status')
const canvas = document.querySelector('canvas')
const manual = new URLSearchParams(location.search).has('helm')
let zoom = 1
function scale(value) {
  zoom = Math.max(1, Math.min(14, value))
  document.querySelector('#reset').textContent = zoom.toFixed(1) + '×'
}
function failed(error) {
  status.textContent = String(error)
  console.error(error)
}
async function show() {
  const {memory}=await init()
  const fleet = manual ? await Fleet.manual(canvas) : await Fleet.create(canvas)
  const meter = monitor(()=>({wasmBytes:memory.buffer.byteLength}))
  meter.scene(manual?'Finch · 2D':'Флот · 4096')
  const pause = document.querySelector('#pause')
  let paused = false
  const release = manual ? bindHelm(fleet, () => paused || document.hidden) : () => {}
  function resize() {
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio))
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * devicePixelRatio))
    fleet.resize(canvas.width, canvas.height)
  }
  resize()
  new ResizeObserver(resize).observe(canvas)
  document.querySelector('#in').onclick = () => scale(zoom * 1.4)
  document.querySelector('#out').onclick = () => scale(zoom / 1.4)
  document.querySelector('#reset').onclick = () => scale(1)
  canvas.onwheel = event => scale(zoom * Math.exp(-event.deltaY * 0.001))
  pause.onclick = () => {
    release()
    paused = !paused
    meter.pause(paused?'Пауза':'Продолжить')
    pause.textContent = paused ? 'Продолжить' : 'Пауза'
    if (!paused) fleet.resume()
  }
  document.onvisibilitychange = () => {
    release()
    if (!document.hidden && !paused) fleet.resume()
  }
  function render() {
    if (!paused && !document.hidden) {
      try {
        const start = performance.now()
        meter.frame(start)
        const line = fleet.frame(zoom)
        meter.add('cpu',performance.now()-start)
        if (line) status.textContent = line
      } catch (error) { return failed(error) }
    }
    requestAnimationFrame(render)
  }
  render()
}
function bindHelm(fleet, inactive) {
  document.title = 'Finch · Ручное управление'
  document.querySelector('#title').textContent = 'FINCH / РУЧНОЙ ПОЛЁТ'
  document.querySelector('#formation').hidden = true
  document.querySelector('#keys').hidden = false
  const link = document.querySelector('#switch')
  link.href = location.pathname
  link.textContent = '← Флот 4096'
  canvas.setAttribute('aria-label', 'Finch сверху. Стрелка показывает направление скорости.')
  const buttons = [...document.querySelectorAll('[data-code]')]
  const pilot = document.querySelector('#pilot')
  const seat = document.querySelector('#seat')
  document.querySelector('#crew').hidden = false
  function refresh() {
    const seated = fleet.seated()
    const delegated = fleet.delegated()
    pilot.disabled = !seated
    pilot.textContent = delegated ? 'P · Вернуть штурвал' : 'P · Пилот'
    seat.textContent = seated ? 'E · Встать' : 'E · Сесть'
    for (const button of buttons) button.disabled = delegated || !seated
    document.querySelector('#title').textContent = 'FINCH / ' + (delegated ? 'ПИЛОТ' : seated ? 'РУЧНОЙ ПОЛЁТ' : 'ИНЕРЦИЯ')
  }
  const release = bindStick(fleet, inactive, buttons, pilot, seat)
  function transfer(toggle) {
    if (inactive()) return
    release()
    toggle()
    refresh()
  }
  pilot.onclick = () => transfer(() => fleet.toggle_pilot())
  seat.onclick = () => transfer(() => fleet.toggle_seat())
  refresh()
  return release
}
show().catch(failed)
