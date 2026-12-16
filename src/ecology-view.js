import * as T from 'three'
import { createTree } from '../vendor/treegen/src/index.js'
import { loadScaledWithAnims } from './assets.js'
import { groundHeight } from './world-forest.js'
import { BUTTERFLY, CROW, wildlifeName } from './ecology-rules.js'

const models = { [BUTTERFLY]: ['Fly', 0.18], [CROW]: ['Peck', 0.52] }
export function createEcologyView(scene, camera, onObserve) {
  const point = new T.Vector3(), critters = {}
  for (const [id, [clipName, height]] of Object.entries(models)) {
    const button = document.getElementById(`observe-${id}`)
    const inst = critters[id] = {button, prep: null, model: null, mixer: null, active: false, t: 0, habitat: null, clipName, height}
    button.onclick = () => { if (inst.active && !button.hidden) onObserve(id, inst.habitat.zoneId) }
    button.setAttribute('aria-label', `${wildlifeName[id]} 관찰`)
  }
  return {
    update(habitats, dt) {
      for (const [id, inst] of Object.entries(critters)) {
        const { button } = inst, tree = inst.habitat = habitats[id]
        if (tree && !inst.prep) inst.prep = loadScaledWithAnims(`ecology-${id}`, inst.height).then(({obj, animations}) => {
          inst.model = obj; obj.visible = false
          obj.traverse(m => { if (m.isMesh) m.castShadow = false })
          inst.mixer = new T.AnimationMixer(obj)
          const clip = animations.find(a => a.name === inst.clipName)
          if (clip) inst.mixer.clipAction(clip).play()
          scene.add(obj)
        }).catch(err => console.warn('Wildlife asset unavailable', err))
        const model = inst.model
        inst.active = Boolean(tree && model)
        button.hidden = true
        if (model) model.visible = inst.active
        if (!inst.active) continue
        const t = inst.t += dt
        inst.mixer.update(dt)
        if (id === BUTTERFLY) {
          model.position.set(tree.x + Math.cos(t * 1.25)*2.3, tree.y+1.9+.45*Math.sin(t*2.1), tree.z + Math.sin(t * 1.25)*1.6)
          model.rotation.y = Math.atan2(-Math.sin(t*1.25)*2.3, Math.cos(t*1.25)*1.6)
        } else {
          const x = tree.x + 2.2, z = tree.z + 1 + Math.sin(t*0.8)*0.55
          model.position.set(x, groundHeight(x,z),z)
          model.rotation.y = Math.PI*0.2
        }
        if (camera.position.distanceTo(model.position) > 60) continue
        point.copy(model.position); point.y += id === CROW ? 0.83 : 0.36; point.project(camera)
        if (Math.abs(point.x) > .88 || Math.abs(point.y) > .72 || point.z <= -1 || point.z >= 1) continue
        const px = Math.round((point.x + 1) * innerWidth / 2), py = Math.round((1 - point.y) * innerHeight / 2)
        button.style.transform = `translate(${px}px,${py}px) translate(-50%,-100%)`
        button.hidden = false
      }
    },
  }
}

// Reuse the engine's woodland timber asset in damp habitats. Mist is kept
// near the floor and is one soft billboard per eligible zone, not full-screen.
export function createHabitatView(scene) {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const ctx = c.getContext('2d'), gradient = ctx.createRadialGradient(32,32,0,32,32,31)
  gradient.addColorStop(0,'#e6f1efb0'); gradient.addColorStop(1,'#e6f1ef00')
  ctx.fillStyle = gradient; ctx.fillRect(0,0,64,64)
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace
  const patches = new Map()
  return (habitats, weather, y) => {
    for (const [id, h] of Object.entries(habitats)) {
      let patch = patches.get(id)
      const anchor = h.mature[0]
      if (anchor && h.moisture >= 58 && !patch) {
        const timber = createTree({ species: 'Mossy Fallen Timber' })
        const mist = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, opacity: 0.26, depthWrite: false }))
        mist.scale.set(15,2,1)
        scene.add(timber,mist)
        patches.set(id, patch = { timber,mist })
      }
      if (!patch) continue
      patch.timber.visible = Boolean(anchor && h.moisture >= 58)
      patch.mist.visible = Boolean(anchor && h.moisture >= 65 && weather !== 'snow')
      if (anchor) {
        const x = anchor.x - 3, z = anchor.z + 4
        patch.timber.position.set(x,y(x,z),z)
        patch.mist.position.set(x,y(x,z)+0.65,z)
      }
    }
  }
}
