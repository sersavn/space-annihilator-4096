import init, { Fleet } from './engine.js'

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
  if (!navigator.gpu) throw Error('Нужен WebGPU. Откройте страницу через localhost или HTTPS.')
  await init()
  const fleet = manual ? await Fleet.manual(canvas) : await Fleet.create(canvas)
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
        const line = fleet.frame(zoom)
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
  const held = new Map()
  function update() {
    const codes = new Set(held.values())
    for (const b of buttons) b.setAttribute('aria-pressed', codes.has(b.dataset.code))
    fleet.controls(codes.has('KeyW'), codes.has('KeyS'), codes.has('KeyA'), codes.has('KeyD'))
  }
  function release() {
    held.clear()
    update()
  }
  window.addEventListener('blur', release)
  window.addEventListener('keydown', e => {
    if (e.repeat || inactive() || e.altKey || e.metaKey || e.ctrlKey ||
        !buttons.some(b => b.dataset.code === e.code)) return
    held.set(e.code, e.code)
    update()
  })
  window.addEventListener('keyup', e => { if (held.delete(e.code)) update() })
  for (const b of buttons) {
    b.onpointerdown = e => {
      if (inactive() || e.button !== 0) return
      b.setPointerCapture(e.pointerId)
      held.set(e.pointerId, b.dataset.code)
      update()
    }
    b.onlostpointercapture = e => { if (held.delete(e.pointerId)) update() }
  }
  release()
  return release
}
show().catch(failed)
