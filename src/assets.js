// Library-sourced GLB assets (Kenney CC0 packs from his asset library).
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js'

const loader = new GLTFLoader()
const cache = new Map()

function loadGltf(name) {
  const file = name.includes('.') ? name : `${name}.glb`
  if (!cache.has(name))
    cache.set(name, loader.loadAsync(`./models/${file}`).then((g) => {
      g.scene.traverse((m) => {
        if (m.isMesh) {
          m.castShadow = true
          if (m.material) m.material.side = T.FrontSide
        }
      })
      return g
    }))
  return cache.get(name)
}

export function loadAsset(name) {
  return loadGltf(name).then((g) => skeletonClone(g.scene))
}

// scale so the model's height becomes targetH metres
export async function loadScaled(name, targetH) {
  const obj = await loadAsset(name)
  const box = new T.Box3().setFromObject(obj)
  const size = box.getSize(new T.Vector3())
  const s = targetH / (size.y || 1)
  obj.scale.setScalar(s)
  // re-ground to y=0 at feet
  const box2 = new T.Box3().setFromObject(obj)
  obj.position.y = -box2.min.y
  const wrap = new T.Group()
  wrap.add(obj)
  return wrap
}

// loadScaled plus the model's animation clips (for skinned characters)
export async function loadScaledWithAnims(name, targetH) {
  const g = await loadGltf(name)
  const obj = skeletonClone(g.scene)
  const box = new T.Box3().setFromObject(obj)
  const size = box.getSize(new T.Vector3())
  const s = targetH / (size.y || 1)
  obj.scale.setScalar(s)
  const box2 = new T.Box3().setFromObject(obj)
  obj.position.y = -box2.min.y
  const wrap = new T.Group()
  wrap.add(obj)
  return { obj: wrap, animations: g.animations }
}

// male-c is the uniformed officer in this pack — not an arboretum visitor
export const VISITOR_MODELS = [
  'character-male-a', 'character-male-b',
  'character-female-a', 'character-female-b', 'character-female-c',
]
