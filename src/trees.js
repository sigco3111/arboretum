// Species registry + engine model cache + instanced rendering + seasons.
import * as T from 'three'
import { isCherryBloomSeason } from './ecology-rules.js'
import { createTree, rules } from '../vendor/treegen/src/index.js'

export const SPECIES = [
  { id: 'oak',    name: 'English Oak',    ko: '참나무',     cost: 1200, appeal: 3, hint: '느리지만 든든한 수목원의 기둥' },
  { id: 'birch',  name: 'Silver Birch',   ko: '자작나무',   cost: 900,  appeal: 2, hint: '하얀 껍질이 산책로에 잘 어울림' },
  { id: 'maple',  name: 'Japanese Maple', ko: '단풍나무',   cost: 1500, appeal: 4, hint: '가을이 기다려지는 나무' },
  { id: 'spruce', name: 'Blue Spruce',    ko: '블루스프루스', cost: 1400, appeal: 3, hint: '사계절 푸른 침엽수' },
  { id: 'cherry', name: 'Cherry Bloom',   ko: '벚나무',     cost: 1800, appeal: 5, hint: '봄마다 사람을 모으는 나무' },
  { id: 'ash',    name: 'Golden Ash',     ko: '물푸레나무', cost: 1100, appeal: 2, hint: '늦가을 황금빛 잎' },
  { id: 'pine',   name: 'Scots Pine',     ko: '소나무',     cost: 1000, appeal: 2, hint: '구불구불한 솔의 정취' },
  { id: 'rmaple', name: 'Red Maple',      ko: '붉은단풍',   cost: 1600, appeal: 4, hint: '붉은 잎이 선명한 교목' },
  { id: 'apple',  name: 'Apple Tree',     ko: '사과나무',   cost: 800,  appeal: 2, hint: '작고 푸근한 과수' },
  { id: 'gum',    name: 'River Red Gum',  ko: '리버 레드검', cost: 2000, appeal: 4, hint: '이국적인 호주 유칼립투스' },
]

export const STAGES = ['묘목', '어린나무', '성목']
const STAGE_SCALE = [0.16, 0.55, 1.0]
// days to reach next stage (index = current stage)
export const STAGE_DAYS = [6, 14, Infinity]

// Per-stage recipe overrides: real shape change, not just scale.
function stageRecipe(speciesName, seed, stage) {
  const base = rules({ species: speciesName, seed })
  const s = STAGE_SCALE[stage]
  const r = { ...base }
  r.height = Math.max(1.2, base.height * s)
  if (stage < 2) {
    r.branches = Math.max(2, Math.round(base.branches * (stage === 0 ? 0.35 : 0.7)))
    r.forks = Math.min(base.forks, stage === 0 ? 2 : 4)
    r.density = base.density * (stage === 0 ? 0.55 : 0.85)
  } else {
    r.branches = Math.round(base.branches * 0.84)
    r.forks = Math.min(base.forks, 6)
    r.leafSize = base.leafSize * 1.1
  }
  return r
}

const EVERGREEN_FORMS = new Set(['pine', 'needle', 'scale'])

// model cache: key `${id}|${stage}` -> { tree, barkMat, leafMat, evergreen, height }
const cache = new Map()
export const TREE_COUNT = () => cache.size

export function buildModel(spec, stage, seed = 7, bareBloom = false, condition = '') {
  const key = spec.id + '|' + stage + (bareBloom ? '|leaves' : '') + (condition ? `|${condition}` : '')
  if (cache.has(key)) return cache.get(key)
  const recipe = stageRecipe(spec.name, seed, stage)
  const tree = createTree({ ...recipe, ...(bareBloom ? { organ: 'none' } : {}), ...(condition && condition !== 'insects' ? { habit: condition } : {}), resolution: 128 })
  const p = tree.parameters
  const entry = {
    tree,
    evergreen: EVERGREEN_FORMS.has(p.shape),
    leafBase: new T.Color(p.leaf),
    autumn: new T.Color(p.autumnColour || '#c9722b'),
    height: p.height,
    stage,
  }
  // collect materials
  tree.traverse((m) => {
    if (!m.isMesh) return
    if (m.material.transparent || m.material.alphaTest > 0 || /leaf|foliage/i.test(m.name))
      entry.leafMat = entry.leafMat || m.material
    else entry.barkMat = entry.barkMat || m.material
  })
  if (!entry.leafMat && condition !== 'dead') {
    // heuristic fallback: second child is foliage
    entry.barkMat = tree.children[0]?.material
    entry.leafMat = tree.children[1]?.material || entry.barkMat
  }
  if (condition === 'insects' && entry.leafMat?.map) {
    const material = entry.leafMat, baseHook = material.onBeforeCompile
    const baseKey = material.customProgramCacheKey.bind(material)
    material.onBeforeCompile = (shader, renderer) => {
      baseHook.call(material, shader, renderer)
      shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', `
        #ifdef USE_MAP
          vec2 uvBite = fract(vMapUv * vec2(88.0, 39.0));
          if (distance(uvBite, vec2(.47,.54)) < .17) diffuseColor.a *= .06;
        #endif
        #include <alphatest_fragment>`)
    }
    material.customProgramCacheKey = () => baseKey() + '|ecology-insect-bites'
  }
  cache.set(key, entry)
  return entry
}

// shared seasonal tint for any list of {leafMat, autumn(Color), evergreen}
export function applySeasonTo(entries, k, f) {
  for (const e of entries) {
    const lm = e.leafMat
    if (!lm) continue
    if (!lm.userData.baseColor) {
      lm.userData.baseColor = lm.color.clone()
      lm.userData.baseOpacity = lm.opacity
    }
    const base = lm.userData.baseColor
    if (e.evergreen) {
      const d = k === 3 ? 0.82 : 1
      lm.color.setRGB(base.r * d, base.g * d, base.b * d)
      continue
    }
    if (k === 0) lm.color.copy(base).lerp(new T.Color('#bfe3a0'), f * 0.35)
    else if (k === 1) lm.color.copy(base)
    else if (k === 2) lm.color.copy(base).lerp(e.autumn, 0.25 + f * 0.7)
    else {
      const o = 1 - Math.min(1, f * 1.6)
      lm.opacity = lm.userData.baseOpacity * o
      lm.color.copy(base).lerp(new T.Color('#caa46a'), 0.4)
    }
    if (k !== 3 && lm.opacity !== lm.userData.baseOpacity) lm.opacity = lm.userData.baseOpacity
  }
}

// far background impostors bake their atlas once, so they cannot follow
// applySeasonTo; tint them through the impostor shader's seasonTint instead.
const WINTER_FAR = new T.Color('#8d7f6c')
export function applyImpostorSeason(forest, byId, k, f) {
  if (!forest) return
  for (const batch of forest.batches ?? []) {
    const far = batch.far
    if (!far) continue
    const u = far.material.uniforms.seasonTint
    const bare = far.material.uniforms.seasonBare
    const e = byId.get(batch.model)
    if (!u || !e) continue
    const c = u.value
    if (bare) bare.value = 1
    if (e.evergreen) {
      const d = k === 3 ? 0.82 : 1
      c.setRGB(d, d, d)
    } else if (k === 0) c.setRGB(1, 1, 1).lerp(new T.Color('#cfe8ac'), f * 0.3)
    else if (k === 1) c.setRGB(1, 1, 1)
    else if (k === 2) c.setRGB(1, 1, 1).lerp(new T.Color(e.autumn).multiplyScalar(1.45), 0.3 + f * 0.7)
    else {
      c.setRGB(1, 1, 1).lerp(WINTER_FAR, Math.min(1, 0.5 + f))
      // bare winter silhouette: erode soft canopy coverage, dense trunk survives
      if (bare) bare.value = 1 + (0.25 + f) * 1.1
    }
  }
}

const EVERGREEN_FORMS2 = EVERGREEN_FORMS // alias for clarity
// build season entries from engine tree models (background forest)
export function seasonEntries(models) {
  const out = []
  for (const tree of models) {
    if (!tree) continue
    const p = tree.parameters || {}
    out.push({
      leafMat: tree.children[1]?.material,
      autumn: new T.Color(p.autumnColour || '#c9722b'),
      evergreen: EVERGREEN_FORMS.has(p.shape),
    })
  }
  return out
}

// ---------- instanced forest ----------
// One InstancedMesh pair per species|stage. Trees are logical records with
// species, stage, position, yaw, scale.
export class Grove {
  constructor(scene, seasonal = false) {
    this.scene = scene
    this.seasonal = seasonal
    this.bloom = true
    this.slots = new Map() // key -> { meshes:[bark,leaf], model, records:[{x,z,yaw,scale}], free:[] }
    this.trees = [] // logical records: {id, spec, stage, x, z, yaw, scale, plantedDay, slotIdx}
    this._m4 = new T.Matrix4()
    this._q = new T.Quaternion()
    this._up = new T.Vector3(0, 1, 0)
    this._s = new T.Vector3()
    this._p = new T.Vector3()
    this._nextId = 1
  }
  _slotFor(spec, stage, condition = '') {
    const bareBloom = this.seasonal && condition !== 'dead' && spec.id === 'cherry' && (stage === 0 || !this.bloom)
    const key = spec.id + '|' + stage + (bareBloom ? '|leaves' : '') + (condition ? `|${condition}` : '')
    if (this.slots.has(key)) return this.slots.get(key)
    const model = buildModel(spec, stage, 7, bareBloom, condition)
    const meshes = []
    for (const src of model.tree.children) {
      if (!src.isMesh) continue
      const im = new T.InstancedMesh(src.geometry, src.material, 256)
      im.count = 0
      im.frustumCulled = false
      im.castShadow = true
      if (src.customDepthMaterial) im.customDepthMaterial = src.customDepthMaterial
      im.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.scene.add(im)
      im.userData.ecoLeaf = src.name === 'leaf' || src.material === model.leafMat
      meshes.push(im)
    }
    const slot = { key, meshes, model, records: [] }
    this.slots.set(key, slot)
    return slot
  }
  _writeMatrix(slot, i, rec) {
    this._q.setFromAxisAngle(this._up, rec.yaw)
    this._p.set(rec.x, rec.y || 0, rec.z)
    this._s.setScalar(rec.scale)
    this._m4.compose(this._p, this._q, this._s)
    for (const m of slot.meshes) m.setMatrixAt(i, this._m4)
  }
  _flush(slot) {
    slot.records.forEach((rec, i) => {
      this._writeMatrix(slot, i, rec)
      rec.slotIdx = i
    })
    for (const m of slot.meshes) {
      m.count = slot.records.length
      m.instanceMatrix.needsUpdate = true
    }
  }
  add(spec, stage, x, z, day) {
    const slot = this._slotFor(spec, stage)
    const rec = {
      id: this._nextId++, spec, stage, x, z,
      yaw: Math.random() * Math.PI * 2,
      scale: 0.9 + Math.random() * 0.2,
      plantedDay: day, slotIdx: -1,
    }
    rec.slot = slot
    slot.records.push(rec)
    this.trees.push(rec)
    this._flush(slot)
    return rec
  }
  _moveToSlot(rec, spec, stage) {
    const from = rec.slot
    if (from) {
      from.records.splice(rec.slotIdx, 1)
      this._flush(from)
    }
    rec.spec = spec
    rec.stage = stage
    const slot = this._slotFor(spec, stage, rec.condition)
    rec.slot = slot
    slot.records.push(rec)
    this._flush(slot)
  }
  setCondition(rec, condition) {
    if ((rec.condition || '') === condition) return
    rec.condition = condition
    this._moveToSlot(rec,rec.spec,rec.stage)
  }
  setStressTint(rec, issue) {
    if (rec.stressTint === issue && rec.tintSlot === rec.slot && rec.tintIndex === rec.slotIdx) return
    rec.stressTint=issue; rec.tintSlot=rec.slot; rec.tintIndex=rec.slotIdx
    const c = new T.Color(issue==='drought'?0xc69461:issue==='insects'?0xd2c47c:0xffffff)
    for (const mesh of rec.slot.meshes) if (mesh.userData.ecoLeaf) { mesh.setColorAt(rec.slotIdx,c); mesh.instanceColor.needsUpdate=true }
  }
  setStage(rec, stage) {
    if (rec.stage === stage) return
    this._moveToSlot(rec, rec.spec, stage)
  }
  remove(rec) {
    const slot = rec.slot
    if (slot && slot.records[rec.slotIdx] === rec) {
      slot.records.splice(rec.slotIdx, 1)
      this._flush(slot)
    }
    const i = this.trees.indexOf(rec)
    if (i !== -1) this.trees.splice(i, 1)
    rec.slot = null
  }
  // wind: update each model once
  updateWind(t, strength) {
    for (const { model } of this.slots.values()) model.tree.updateWind(t, strength)
  }
  // season: k 0=spring 1=summer 2=autumn 3=winter, f = blend within season 0..1
  applySeason(k, f) {
    if (this.seasonal && isCherryBloomSeason(k) !== this.bloom) {
      this.bloom = isCherryBloomSeason(k)
      for (const rec of this.trees) if (!rec.dead && rec.spec.id === 'cherry' && rec.stage >= 1) this._moveToSlot(rec, rec.spec, rec.stage)
    }
    applySeasonTo(
      [...this.slots.values()].map(({ model }) => ({
        leafMat: model.leafMat,
        autumn: model.autumn,
        evergreen: model.evergreen,
      })),
      k, f,
    )
  }
  stats() {
    let calls = 0
    for (const s of this.slots.values()) calls += s.meshes.length
    return { models: this.slots.size, meshes: calls, trees: this.trees.length }
  }
}
