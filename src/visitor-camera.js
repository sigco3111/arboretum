import { Vector3, MathUtils } from 'three'
import { groundHeight } from './world-forest.js'

// View state lives only for this visit. It never changes the simulation or save.
export function createVisitorCamera(camera) {
  let target = null, mode = 'third', yaw = 0, x = 0, z = 0, feet = 0
  const look = new Vector3()
  return {
    get target() { return target },
    get mode() { return mode },
    start(v, view = mode) {
      if (v !== target) {
        target = v
        x = v.mesh.position.x; z = v.mesh.position.z
        feet = groundHeight(x, z)
        yaw = v.mesh.rotation.y
      }
      mode = view
    },
    stop() { target = null },
    update(dt) {
      const { position, rotation } = target.mesh
      const ease = 1 - Math.exp(-dt * 10)
      x = MathUtils.lerp(x, position.x, ease)
      z = MathUtils.lerp(z, position.z, ease)
      const turn = rotation.y - yaw
      yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease
      const forwardX = Math.sin(yaw), forwardZ = Math.cos(yaw)
      feet = MathUtils.lerp(feet, groundHeight(x,z), ease)
      const first = mode === 'first'
      const distance = first ? .22 : -6.3
      const px = x + forwardX * distance, pz = z + forwardZ * distance
      const height = first ? (target.sitting ? 1.3 : 1.63) : 3.0
      camera.position.set(px, Math.max(feet + height, groundHeight(px,pz) + .45), pz)
      look.set(x + forwardX * (first ? 16 : 3.2), feet + (first ? height : 1.3), z + forwardZ * (first ? 16 : 3.2))
      camera.lookAt(look)
    },
  }
}
