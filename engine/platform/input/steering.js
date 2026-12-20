// Mouse capture permits continuous turns. Dragging also works on touch screens.
export function steering(canvas, hint, turn) {
  const original = hint.textContent
  let active = false, drag
  function help() {
    const mouse = document.pointerLockElement === canvas
      ? 'Мышь — направление · Esc — освободить курсор'
      : 'Щелчок — захват мыши · Поворот перетаскиванием'
    hint.textContent = active ? mouse+' · H — интерфейс' : original
  }
  canvas.addEventListener('pointerdown', e => {
    if (!active || document.pointerLockElement || e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    drag = { id:e.pointerId, x:e.clientX, y:e.clientY, moved:false }
  })
  canvas.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId || !active) return
    const dx = e.clientX-drag.x, dy = e.clientY-drag.y
    if (dx || dy) drag.moved = true
    drag.x = e.clientX
    drag.y = e.clientY
    turn(dx,dy)
  })
  canvas.addEventListener('pointerup', e => {
    if (active && drag?.id === e.pointerId && !drag.moved && e.pointerType === 'mouse') {
      canvas.requestPointerLock?.()?.catch(() => help())
    }
  })
  canvas.addEventListener('lostpointercapture', () => {drag = null})
  document.addEventListener('mousemove', e => {
    if (active && document.pointerLockElement === canvas) turn(e.movementX,e.movementY)
  })
  document.addEventListener('pointerlockchange',help)
  return enabled => {
    active = enabled
    drag = null
    if (!active && document.pointerLockElement === canvas) document.exitPointerLock()
    help()
  }
}
