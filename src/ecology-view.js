import * as T from 'three'
import { createTree } from '../vendor/treegen/src/index.js'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'
import { loadScaledWithAnims } from './assets.js'
import { groundHeight } from './world-forest.js'
import { BUTTERFLY, CROW, RABBIT, EAGLE, SQUIRREL, wildlifeName } from './ecology-rules.js'

const models = { [BUTTERFLY]: ['Fly', 0.18], [CROW]: ['Peck', 0.52], [RABBIT]: ['eat', 0.58], [EAGLE]: ['Fly', 0.82], [SQUIRREL]: ['', 0.48] }
export function createEcologyView(scene, camera, onObserve) {
  const point = new T.Vector3(), critters = {}
  const tracks = new T.Group(); tracks.visible = false; scene.add(tracks)
  const pad = document.createElement('canvas'); pad.width = pad.height = 64
  const ink = pad.getContext('2d'); ink.fillStyle = '#597181a8'
  for (const [x,y,rx,ry,a] of [[20,30,6,12,-.18],[43,36,6,12,.18],[27,51,4,8,-.1],[38,55,4,8,.1]]) {
    ink.beginPath(); ink.ellipse(x,y,rx,ry,a,0,Math.PI*2); ink.fill()
  }
  const tex = new T.CanvasTexture(pad); tex.colorSpace=T.SRGBColorSpace
  const trackMaterial = new T.MeshBasicMaterial({map:tex, transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1})
  const trackGeo = new T.PlaneGeometry(.82,.82).rotateX(-Math.PI/2)
  for (let i=0;i<7;i++) tracks.add(new T.Mesh(trackGeo,trackMaterial))
  for (const [id, [clipName, height]] of Object.entries(models)) {
    const button = document.getElementById(`observe-${id}`)
    const inst = critters[id] = {button, prep: null, model: null, mixer: null, active: false, t: 0, habitat: null, clipName, height}
    button.onclick = () => { if (inst.active && !button.hidden) onObserve(id, inst.habitat.zoneId) }
    button.setAttribute('aria-label', `${wildlifeName[id]} 관찰`)
  }
  return {
    update(habitats, dt) {
      const marks = []
      for (const [id, inst] of Object.entries(critters)) {
        const { button } = inst, tree = inst.habitat = habitats[id]
        if (tree && !inst.prep) inst.prep = loadScaledWithAnims(`ecology-${id}`, inst.height).then(({obj, animations}) => {
          inst.model = obj; obj.visible = false
          obj.traverse(m => { if (m.isMesh) m.castShadow = false })
          inst.mixer = new T.AnimationMixer(obj)
          const clip = animations.find(a => a.name === inst.clipName || a.name.endsWith(`|${inst.clipName}`))
          if (clip) inst.mixer.clipAction(clip).play()
          if (id === EAGLE) {
            obj.visible = true
            inst.flock = [obj]
            inst.extraMixers = []
            for (let i=1;i<3;i++) {
              const bird = cloneSkeleton(obj); inst.flock.push(bird)
              const m = new T.AnimationMixer(bird); if (clip) m.clipAction(clip).play(); m.update(i*.15); inst.extraMixers.push(m)
            }
            const group = new T.Group(); group.add(...inst.flock); inst.model = group
            scene.add(group)
          } else scene.add(obj)
        }).catch(err => console.warn('Wildlife asset unavailable', err))
        const model = inst.model
        inst.active = Boolean(tree && model)
        button.hidden = true
        if (model) model.visible = inst.active
        if (id === RABBIT) {
          tracks.visible = Boolean(tree)
          if (tree) tracks.children.forEach((mark,i) => {
            const x=tree.x-2.7+i*.71,z=tree.z+4.4-i*.5+Math.sin(i)*.25
            mark.position.set(x,groundHeight(x,z)+.065,z); mark.rotation.y=-.66
          })
        }
        if (!inst.active) continue
        const t = inst.t += dt
        inst.mixer.update(dt)
        inst.extraMixers?.forEach(m => m.update(dt))
        if (id === BUTTERFLY) {
          model.position.set(tree.x + Math.cos(t * 1.25)*2.3, tree.y+1.9+.45*Math.sin(t*2.1), tree.z + Math.sin(t * 1.25)*1.6)
          model.rotation.y = Math.atan2(-Math.sin(t*1.25)*2.3, Math.cos(t*1.25)*1.6)
        } else if (id === SQUIRREL) {
          const x=tree.x-2.5+Math.sin(t*.85)*1.7,z=tree.z+1.5+Math.cos(t*.85)*.75
          model.position.set(x,groundHeight(x,z)+Math.max(0,Math.sin(t*11))*.11,z)
          model.rotation.y=Math.atan2(Math.cos(t*.85)*1.7,-Math.sin(t*.85)*.75)
        } else if (id === RABBIT) {
          const x=tree.x+2.2, z=tree.z+1.1
          model.position.set(x,groundHeight(x,z),z); model.rotation.y=.45
        } else if (id === EAGLE) {
          model.position.set(tree.x+Math.sin(t*.18)*12,tree.y+15.2+Math.sin(t*.45)*.7,tree.z-5)
          model.rotation.y = Math.cos(t*.18)>0 ? Math.PI/2 : -Math.PI/2
          inst.flock.forEach((bird,i)=>bird.position.set((i===1?-1:1)*(i?2:0),-.45*i,-i*2.5))
        } else {
          const x = tree.x + 2.2, z = tree.z + 1 + Math.sin(t*0.8)*0.55
          model.position.set(x, groundHeight(x,z),z)
          model.rotation.y = Math.PI*0.2
        }
        if (camera.position.distanceTo(model.position) > 60) continue
        point.copy(model.position); point.y += id === CROW || id === RABBIT ? .83 : .36; point.project(camera)
        if (Math.abs(point.x) > .88 || Math.abs(point.y) > .72 || point.z <= -1 || point.z >= 1) continue
        const px = Math.round((point.x + 1) * innerWidth / 2)
        let py = Math.round((1 - point.y) * innerHeight / 2)
        while (marks.some(([sx,sy])=>Math.abs(px-sx)<110 && Math.abs(py-sy)<48)) py-=50
        if (py<85) continue
        marks.push([px,py])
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
      const anchor = h.shelter[0]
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
