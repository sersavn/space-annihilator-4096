import init, { Fleet } from './engine.js'

const status = document.querySelector('#status')
const canvas = document.querySelector('canvas')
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
  const fleet = await Fleet.create(canvas)
  const pause = document.querySelector('#pause')
  let paused = false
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
    paused = !paused
    pause.textContent = paused ? 'Продолжить' : 'Пауза'
    if (!paused) fleet.resume()
  }
  document.onvisibilitychange = () => { if (!document.hidden) fleet.resume() }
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
show().catch(failed)
