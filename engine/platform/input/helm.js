export function bindStick(fleet, inactive, buttons, pilot, seat) {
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
    if (e.repeat || inactive() || e.altKey || e.metaKey || e.ctrlKey) return
    if (e.code === 'KeyP') return pilot.click()
    if (e.code === 'KeyE') return seat.click()
    if (!buttons.some(b => !b.disabled && b.dataset.code === e.code)) return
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
