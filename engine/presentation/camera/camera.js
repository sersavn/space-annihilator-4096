export function frameShip(camera,orbit,model) {
  const radius = Math.hypot(model.width,model.height,model.length)/2
  const distance = radius * 4.1 / Math.min(1,camera.aspect)
  orbit.minDistance = radius * .7
  orbit.maxDistance = distance * 3
  camera.position.set(1,.74,-.8).setLength(distance)
  orbit.update()
}

export function follow(camera,orientation,model) {
  const distance = Math.hypot(model.width,model.height,model.length)*2.35/Math.min(1,camera.aspect)
  const elevation = .35
  camera.position.set(0,elevation,1).setLength(distance).applyQuaternion(orientation)
  camera.quaternion.copy(orientation)
  camera.rotateX(-Math.atan(elevation))
}
