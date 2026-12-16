// Visitors: Kenney Mini Characters (CC0) from the asset library, walking the trail.
import * as T from 'three'
import { groundHeight } from './world-forest.js'
import { loadScaledWithAnims, VISITOR_MODELS } from './assets.js'

async function makePerson() {
  const name = VISITOR_MODELS[Math.floor(Math.random() * VISITOR_MODELS.length)]
  const { obj, animations } = await loadScaledWithAnims(name, 1.5 + Math.random() * 0.3)
  let mixer = null
  const walk = animations.find((a) => a.name === 'walk')
  if (walk) {
    mixer = new T.AnimationMixer(obj)
    const action = mixer.clipAction(walk)
    action.play()
    action.timeScale = 1.1 + Math.random() * 0.3
    mixer.update(Math.random() * 1) // desynchronise strides
  }
  return { obj, mixer }
}

export class VisitorSystem {
  constructor(scene, trail, entrance) {
    this.scene = scene
    this.trail = trail // [[x,z], ...] from entrance to far end
    this.entrance = entrance
    this.list = []
    this.finishedQueue = []
  }
  drainFinished() {
    const q = this.finishedQueue
    this.finishedQueue = []
    return q
  }
  async spawn(targetZones) {
    let g, mixer
    try {
      const p = await makePerson()
      g = p.obj; mixer = p.mixer
    } catch {
      return null
    }
    const [ex, ez] = this.trail[0]
    g.position.set(ex + (Math.random() * 3 - 1.5), 0, ez)
    if (this.disposed) return
    this.scene.add(g)
    const zoneTargets = [...targetZones]
    const detourIdxs = []
    for (const z of zoneTargets) {
      const cx = (z.rect.x0 + z.rect.x1) / 2
      const cz = (z.rect.z0 + z.rect.z1) / 2
      let best = 0, bd = Infinity
      this.trail.forEach(([x, zz], i) => {
        const d = Math.abs(zz - cz)
        if (d < bd) { bd = d; best = i }
      })
      detourIdxs.push({ i: best, cx, cz, id: z.id })
    }
    detourIdxs.sort((a, b) => a.i - b.i)
    const pts = []
    let di = 0
    for (let i = 0; i < this.trail.length; i++) {
      pts.push(this.trail[i])
      while (di < detourIdxs.length && detourIdxs[di].i === i) {
        const d = detourIdxs[di]
        pts.push([d.cx, d.cz, d.id])
        pts.push(this.trail[i])
        di++
      }
    }
    for (let i = this.trail.length - 2; i >= 0; i--) pts.push(this.trail[i])
    const v = {
      mesh: g, mixer, plan: pts, speed: 4.5 + Math.random() * 2,
      visited: [], dwell: 0, done: false, bobPhase: Math.random() * 6,
    }
    this.list.push(v)
    return v
  }
  update(dt) {
    for (const v of this.list) {
      if (v.mixer) v.mixer.update(v.dwell > 0 ? dt * 0.15 : dt * (v.speed / 5))
      const target = v.plan[0]
      if (!target) { v.done = true; continue }
      if (v.dwell > 0) {
        v.dwell -= dt
        v.mesh.rotation.y += dt * 0.4
        if (v.dwell <= 0) v.plan.shift()
      } else {
        const dx = target[0] - v.mesh.position.x
        const dz = target[1] - v.mesh.position.z
        const dist = Math.hypot(dx, dz)
        if (dist < 1.4) {
          if (target[2] && !v.visited.includes(target[2])) {
            v.visited.push(target[2])
            v.dwell = 3 + Math.random() * 3
            continue
          }
          v.plan.shift()
          continue
        }
        const step = Math.min(dist, v.speed * dt)
        v.mesh.position.x += (dx / dist) * step
        v.mesh.position.z += (dz / dist) * step
        v.mesh.rotation.y = Math.atan2(dx, dz)
        v.bobPhase += dt * 9
      }
      v.mesh.position.y =
        groundHeight(v.mesh.position.x, v.mesh.position.z) +
        (v.dwell > 0 ? 0 : Math.abs(Math.sin(v.bobPhase)) * 0.05)
    }
    for (const v of this.list.filter((x) => x.done)) {
      this.finishedQueue.push(v)
      this.scene.remove(v.mesh) // shared GLTF geometry/materials stay cached
    }
    this.list = this.list.filter((x) => !x.done)
  }
}
