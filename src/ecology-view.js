import * as T from 'three'
import { loadScaledWithAnims } from './assets.js'

export function createEcologyView(scene, camera, onObserve) {
  const button = document.getElementById('observe-butterfly')
  const point = new T.Vector3()
  let tree, critter, mixer, prep, t = 0, active = false
  button.onclick = () => { if (active && !button.hidden) onObserve() }
  const ensureModel = () => {
    if (prep) return
    prep = loadScaledWithAnims('ecology-butterfly', 0.18).then(({obj, animations}) => {
      critter = obj
      critter.visible = false
      critter.traverse(m => { if (m.isMesh) m.castShadow = false })
      mixer = new T.AnimationMixer(critter)
      const clip = animations.find(a => a.name === 'Fly')
      if (clip) mixer.clipAction(clip).play()
      scene.add(critter)
    }).catch(err => console.warn('Butterfly asset unavailable', err))
  }
  return {
    update(habitat, dt) {
      tree = habitat
      if (tree) ensureModel()
      active = Boolean(tree && critter)
      button.hidden = true
      if (critter) critter.visible = active
      if (!active) return
      t += dt
      mixer.update(dt)
      const x = Math.cos(t * 1.25) * 2.3, z = Math.sin(t * 1.25) * 1.6
      critter.position.set(tree.x + x, tree.y + 1.9 + 0.45 * Math.sin(t * 2.1), tree.z + z)
      critter.rotation.y = Math.atan2(-Math.sin(t * 1.25) * 2.3, Math.cos(t * 1.25) * 1.6)
      if (camera.position.distanceTo(critter.position) > 60) return
      point.copy(critter.position); point.y += 0.36; point.project(camera)
      if (Math.abs(point.x) > 0.88 || Math.abs(point.y) > 0.72 || point.z <= -1 || point.z >= 1) return
      const px = Math.round((point.x + 1) * innerWidth / 2), py = Math.round((1 - point.y) * innerHeight / 2)
      button.style.transform = `translate(${px}px,${py}px) translate(-50%,-100%)`
      button.hidden = false
    },
  }
}
