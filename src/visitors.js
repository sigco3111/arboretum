// Visitors: Kenney Mini Characters (CC0) from the asset library, walking the trail.
import * as T from 'three'
import { groundHeight } from './world-forest.js'
import { loadScaledWithAnims, VISITOR_MODELS } from './assets.js'

async function makePerson() {
  const name = VISITOR_MODELS[Math.floor(Math.random() * VISITOR_MODELS.length)]
  const { obj, animations } = await loadScaledWithAnims(name, 1.5 + Math.random() * 0.3)
  let mixer = null, actions = {}
  if (animations.length) {
    mixer = new T.AnimationMixer(obj)
    for (const n of ['walk', 'sit', 'idle', 'emote-yes', 'emote-no']) {
      const clip = animations.find((a) => a.name === n)
      if (clip) actions[n] = mixer.clipAction(clip)
    }
    if (actions.walk) {
      actions.walk.play()
      actions.walk.timeScale = 1.1 + Math.random() * 0.3
      mixer.update(Math.random() * 1) // desynchronise strides
    }
  }
  return { obj, mixer, actions }
}
// crossfade the active clip; one-shots (emotes) clamp and return to walk
function play(v, name, once = false) {
  const next = v.actions?.[name]
  if (!next || v.current === next) return
  next.reset()
  if (once) { next.setLoop(T.LoopOnce); next.clampWhenFinished = true }
  next.fadeIn(0.25).play()
  if (v.current) v.current.fadeOut(0.25)
  v.current = next
}

export class VisitorSystem {
  constructor(scene, trail, entrance, benches = {}) {
    this.scene = scene
    this.trail = trail // [[x,z], ...] from entrance to far end
    this.entrance = entrance
    this.benches = benches // zoneId -> [{x, z, yaw}]
    this.list = []
    this.nextId = 1
    this.finishedQueue = []
    this.reactions = [] // {v, zoneId} drained by the game loop
  }
  drainReactions() {
    const q = this.reactions
    this.reactions = []
    return q
  }
  drainFinished() {
    const q = this.finishedQueue
    this.finishedQueue = []
    return q
  }
  async spawn(targetZones) {
    let g, mixer, actions = {}
    try {
      const p = await makePerson()
      g = p.obj; mixer = p.mixer; actions = p.actions
    } catch {
      return null
    }
    const [ex, ez] = this.trail[0]
    const [nx, nz] = this.trail[1] || [ex, ez - 1]
    g.position.set(ex + (Math.random() * 3 - 1.5), groundHeight(ex, ez), ez)
    g.rotation.y = Math.atan2(nx - ex, nz - ez)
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
        const seats = this.benches[d.id] || []
        const bench = seats[Math.floor(Math.random() * seats.length)]
        if (bench && Math.random() < 0.45) pts.push([bench.x, bench.z, d.id, 'bench', bench])
        pts.push(this.trail[i])
        di++
      }
    }
    for (let i = this.trail.length - 2; i >= 0; i--) pts.push(this.trail[i])
    const v = {
      id: this.nextId++, mesh: g, mixer, actions, current: actions.walk, plan: pts, speed: 4.5 + Math.random() * 2,
      visited: [], dwell: 0, done: false, bobPhase: Math.random() * 6, sitting: null, reacting: 0,
    }
    this.list.push(v)
    return v
  }
  // happy/unhappy reaction: pause, play the emote, walk on
  react(v, kind) {
    if (v.done || v.sitting) return
    v.reacting = 1.7
    play(v, kind === 'yes' ? 'emote-yes' : 'emote-no', true)
  }
  update(dt) {
    if (dt <= 0) return
    for (const v of this.list) {
      if (v.mixer) v.mixer.update(v.sitting || v.reacting ? dt : v.dwell > 0 ? dt * 0.15 : dt * (v.speed / 5))
      if (v.reacting > 0) {
        v.reacting = Math.max(0, v.reacting - dt)
        if (!v.reacting) play(v, 'walk')
        continue
      }
      const target = v.plan[0]
      if (!target) { v.done = true; continue }
      if (v.dwell > 0) {
        v.dwell -= dt
        if (!v.sitting && !v.reacting) v.mesh.rotation.y += dt * 0.4
        if (v.dwell <= 0) {
          const stop = v.plan.shift()
          if (v.sitting) {
            v.sitting.occupied = false
            v.sitting = null
            play(v, 'walk')
          }
          if (stop?.[2] && !stop[3]) {
            this.reactions.push({ v, zoneId: stop[2] })
          }
        }
      } else {
        const dx = target[0] - v.mesh.position.x
        const dz = target[1] - v.mesh.position.z
        const dist = Math.hypot(dx, dz)
        if (dist < (target[3] === 'bench' ? 0.12 : 1.4)) {
          if (target[3] === 'bench') {
            // sit on the bench, facing its direction
            const bench = target[4]
            if (bench.occupied || !v.actions.sit) { v.plan.shift(); continue }
            bench.occupied = true
            v.sitting = bench
            v.dwell = 6 + Math.random() * 4
            v.mesh.position.x = bench.x + 0.22 * Math.sin(bench.yaw)
            v.mesh.position.z = bench.z + 0.22 * Math.cos(bench.yaw)
            v.mesh.rotation.y = bench.yaw
            play(v, 'sit')
            continue
          }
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
        (v.dwell > 0 ? 0 : Math.abs(Math.sin(v.bobPhase)) * 0.05) +
        (v.sitting ? 0.49 : 0)
    }
    for (const v of this.list.filter((x) => x.done)) {
      this.finishedQueue.push(v)
      this.scene.remove(v.mesh) // shared GLTF geometry/materials stay cached
    }
    this.list = this.list.filter((x) => !x.done)
  }
}
