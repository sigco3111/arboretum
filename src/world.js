// Forest-based world: the upstream studio's forest scene as the game map,
// with gameplay clearings (zones, nursery, entrance) carved in.
import * as T from 'three'
import { planForest } from '../vendor/treegen/src/forest/plan.js'
import { createForestModel } from '../vendor/treegen/src/forest/model.js'
import { assembleForest } from '../vendor/treegen/src/forest/render.js'
import { bakeImpostor } from '../vendor/treegen/src/index.js'
import { forestAtlasOptions } from '../vendor/treegen/src/forest/render.js'
import * as WF from './world-forest.js'
import { SPECIES } from './trees.js'
import { loadScaled } from './assets.js'

export const SEED = 734

// zones/nursery/entrance are positioned relative to the site radius once planned
export const ZONES = [
  { id: 'A', ko: '참나무 광장', rel: { x0: -0.88, z0: -0.18, x1: -0.22, z1: 0.38 }, cost: 0,     premium: false },
  { id: 'B', ko: '단풍 연못가', rel: { x0: 0.22,  z0: -0.18, x1: 0.88,  z1: 0.38 },  cost: 8000,  premium: false },
  { id: 'C', ko: '하늘 정원',   rel: { x0: -0.34, z0: -0.9,  x1: 0.34,  z1: -0.42 }, cost: 22000, premium: true },
]
const NURSERY_REL = { x0: 0.24, z0: 0.52, x1: 0.62, z1: 0.82 }
export const NURSERY = { rect: null, ko: '묘목장' }
export const ENTRANCE = { x: 0, z: 0 }
export let PATHS = []
export let PLOT = { w: 400, d: 300 }

const toRect = (rel, r) => ({ x0: rel.x0 * r, z0: rel.z0 * r, x1: rel.x1 * r, z1: rel.z1 * r })

function inRects(x, z, rects, pad = 0) {
  return rects.some((r) => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad)
}

export function buildWorld(scene, renderer) {
  const group = new T.Group()
  scene.add(group)

  // ---- plan the stand ----
  const plan = planForest(
    { species: SPECIES.map((s) => s.name) },
    { seed: SEED, count: 340, speciesLimit: 6, variants: 2, grouping: 0.85, relief: 0.42, trail: true },
  )
  const r = plan.site.radius
  PLOT = { w: r * 2.4, d: r * 2.4 }

  for (const z of ZONES) z.rect = toRect(z.rel, r)
  NURSERY.rect = toRect(NURSERY_REL, r)
  ENTRANCE.x = WF.trailX ? 0 : 0 // set after site registration below
  WF.setSite(plan.site)
  ENTRANCE.x = WF.trailX(0.92 * r)
  ENTRANCE.z = 0.92 * r

  const gameplayRects = [
    ...ZONES.map((z) => z.rect),
    NURSERY.rect,
    { x0: ENTRANCE.x - 0.16 * r, z0: 0.78 * r, x1: ENTRANCE.x + 0.16 * r, z1: 1.0 * r },
  ]
  WF.setFlattenRects(gameplayRects)

  // trail path for visitors: sample the winding trail, plus branches to zones/nursery
  const trailPts = []
  for (let z = 0.92 * r; z >= -0.75 * r; z -= r * 0.08) trailPts.push([WF.trailX(z), z])
  PATHS = { trail: trailPts }

  // ---- background forest (gameplay areas excluded) ----
  const bgInstances = plan.instances.filter((it) => !inRects(it.x, it.z, gameplayRects, 6))
  const bgPlan = { ...plan, instances: bgInstances }
  const models = []
  const modelIds = [...new Set(bgInstances.map((i) => i.model))]
  for (const id of modelIds) models[id] = createForestModel(plan.models[id], {})
  const atlases = []
  for (const id of modelIds) {
    if (!models[id].recipe.planes) atlases[id] = bakeImpostor(renderer, models[id], forestAtlasOptions)
  }
  const forest = assembleForest(bgPlan, models, atlases, {})
  group.add(forest)
  // reposition each instance's y via meshes? instances share matrices inside batches; instead
  // the plan's y stays 0 — terrain relief near forest edge is kept low by the mask only in
  // gameplay rects, so background trees at y=0 float over hills. Re-bake instance heights:
  applyForestHeights(forest, bgInstances)

  // ---- terrain + grass ----
  const groundParams = WF.defaultGround(plan)
  const rng = (() => { let s = 42; return () => (s = (s * 16807) % 2147483647) / 2147483647 })()
  const floor = WF.terrain({ site: plan.site, instances: bgInstances }, rng, groundParams)
  group.add(floor)
  const grass = WF.grassField({ site: plan.site }, groundParams)
  group.add(grass)

  // ---- zone clearings: soft tint rings conforming to terrain ----
  const zoneMeshes = {}
  for (const z of ZONES) {
    const { x0, z0, x1, z1 } = z.rect
    const seg = 24
    const geo = new T.PlaneGeometry(x1 - x0, z1 - z0, seg, seg).rotateX(-Math.PI / 2)
    const pos = geo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + (x0 + x1) / 2
      const zz = pos.getZ(i) + (z0 + z1) / 2
      pos.setY(i, WF.groundHeight(x, zz) + 0.07)
    }
    geo.computeVertexNormals()
    const m = new T.Mesh(
      geo,
      new T.MeshLambertMaterial({ color: '#e8ddb8', transparent: true, opacity: 0.0 }),
    )
    m.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2)
    geo.translate(-(x0 + x1) / 2, 0, -(z0 + z1) / 2)
    group.add(m)
    zoneMeshes[z.id] = m
  }

  // entrance: Kenney Coaster Kit park-entrance arch (CC0) with the 樹木園 board hung on it
  const entranceCover = new T.Group()
  entranceCover.name = 'Entrance arch and sign'
  group.add(entranceCover)
  const gateH = WF.groundHeight(ENTRANCE.x, ENTRANCE.z)
  loadScaled('park-entrance', 7.2).then((g) => {
    // the kit's blank flag slabs on the gate tops read as defects on a calm
    // arboretum entrance — clip every triangle above 78% of the model height
    g.traverse((m) => {
      if (!m.isMesh) return
      const geo = m.geometry
      const pos = geo.attributes.position
      const idx = geo.index
      let maxY = -Infinity
      for (let i = 0; i < pos.count; i++) maxY = Math.max(maxY, pos.getY(i))
      const cut = maxY * 0.78
      const keep = []
      const triCount = (idx ? idx.count : pos.count) / 3
      for (let t = 0; t < triCount; t++) {
        const a = idx ? idx.getX(t * 3) : t * 3
        const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
        const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
        if (Math.min(pos.getY(a), pos.getY(b), pos.getY(c)) < cut) keep.push(a, b, c)
      }
      geo.setIndex(keep)
      // material pass: the kit's flat pale plastic reads wrong in the forest
      // light — warm it into aged stone and grow moss up from the base
      const maxY2 = (() => { let m = 0; for (let i = 0; i < pos.count; i++) m = Math.max(m, pos.getY(i)); return m })()
      const colors = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) {
        const t = Math.min(1, pos.getY(i) / maxY2)
        // moss/weathering band: strong at ground, fades out by 45% height
        const moss = Math.max(0, 1 - t / 0.45)
        const shade = 1 - 0.42 * moss
        colors[i * 3] = shade * (1 - 0.28 * moss)   // red dips harder
        colors[i * 3 + 1] = shade * (1 - 0.10 * moss) // green holds → mossy hue
        colors[i * 3 + 2] = shade * (1 - 0.45 * moss) // blue dips hardest
      }
      geo.setAttribute('color', new T.BufferAttribute(colors, 3))
      if (m.material) {
        m.material = m.material.clone()
        m.material.vertexColors = true
        m.material.color = new T.Color('#d9c6a3') // warm aged-stone tint
        if ('roughness' in m.material) m.material.roughness = 1
        if ('metalness' in m.material) m.material.metalness = 0
        // faces turned away from the sun (arch underside, inner pillars) went
        // flat dark gray — the colormap texels there are dark, so a warm flat
        // self-light lifts them back to stone without touching lit faces much
        if ('emissive' in m.material) m.material.emissive = new T.Color('#4a3f30')
      }
    })
    g.position.set(ENTRANCE.x, gateH, ENTRANCE.z)
    entranceCover.add(g)
  })
  const signCv = document.createElement('canvas')
  signCv.width = 512; signCv.height = 128
  const sg = signCv.getContext('2d')
  sg.fillStyle = '#f3ecd9'; sg.fillRect(0, 0, 512, 128)
  sg.strokeStyle = '#8a7a58'; sg.lineWidth = 6; sg.strokeRect(8, 8, 496, 112)
  sg.fillStyle = '#2e5d43'; sg.font = '700 64px serif'; sg.textAlign = 'center'; sg.textBaseline = 'middle'
  sg.fillText('樹 木 園', 256, 68)
  const signTex = new T.CanvasTexture(signCv)
  signTex.colorSpace = T.SRGBColorSpace
  const sign = new T.Mesh(
    new T.BoxGeometry(6.4, 1.6, 0.3),
    [null, null, null, null,
      new T.MeshLambertMaterial({ map: signTex }),
      new T.MeshLambertMaterial({ color: '#f3ecd9' })]
      .map((m, i) => m || new T.MeshLambertMaterial({ color: '#e8e0c8' })),
  )
  sign.position.set(ENTRANCE.x, gateH + 4.6, ENTRANCE.z + 0.4)
  entranceCover.add(sign)

  // fountain feature beside the entrance plaza (Tiny Treats Pretty Park, CC0)
  loadScaled('fountain.gltf', 2.6).then((g) => {
    const fx = ENTRANCE.x - 11, fz = ENTRANCE.z - 7
    g.position.set(fx, WF.groundHeight(fx, fz), fz)
    group.add(g)
  })

  // street lanterns flanking the gate (Tiny Treats Pretty Park)
  for (const dx of [-7.2, 7.2]) {
    loadScaled('street_lantern.gltf', 3.4).then((g) => {
      g.position.set(ENTRANCE.x + dx, WF.groundHeight(ENTRANCE.x + dx, ENTRANCE.z), ENTRANCE.z)
      group.add(g)
    })
  }

  // low fence around the nursery yard (Kenney Nature Kit)
  {
    const { x0: fx0, z0: fz0, x1: fx1, z1: fz1 } = NURSERY.rect
    const fenceAt = (x, z, rotY) =>
      loadScaled('fence_simple', 1.0).then((g) => {
        g.position.set(x, WF.groundHeight(x, z), z)
        g.rotation.y = rotY
        group.add(g)
      })
    const step = 2.1
    for (let x = fx0; x <= fx1; x += step) { fenceAt(x, fz0, 0); fenceAt(x, fz1, 0) }
    for (let z = fz0 + step; z < fz1; z += step) { fenceAt(fx0, z, Math.PI / 2); fenceAt(fx1, z, Math.PI / 2) }
  }

  // ---- nursery yard: soil beds on the flat clearing ----
  const { x0, z0, x1, z1 } = NURSERY.rect
  const yard = new T.Mesh(
    new T.PlaneGeometry(x1 - x0, z1 - z0, 12, 6),
    new T.MeshLambertMaterial({ color: '#a8927a' }),
  )
  yard.rotation.x = -Math.PI / 2
  {
    const pos = yard.geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + (x0 + x1) / 2
      const z = pos.getZ(i) + (z0 + z1) / 2
      pos.setY(i, WF.groundHeight(x, z) + 0.06)
    }
    yard.geometry.computeVertexNormals()
    yard.geometry.translate(-(x0 + x1) / 2, 0, -(z0 + z1) / 2)
  }
  yard.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2)
  yard.receiveShadow = true
  group.add(yard)

  const beds = []
  // tilled-soil bed tops: dark earth with groove rows (canvas texture)
  const soilCv = document.createElement('canvas')
  soilCv.width = soilCv.height = 128
  {
    const g = soilCv.getContext('2d')
    g.fillStyle = '#4c3a28'
    g.fillRect(0, 0, 128, 128)
    for (let y = 0; y < 128; y += 16) {
      g.fillStyle = '#3d2e1f'
      g.fillRect(0, y, 128, 5)
      g.fillStyle = '#5d4932'
      g.fillRect(0, y + 5, 128, 3)
    }
    for (let i = 0; i < 900; i++) {
      const v = 40 + Math.random() * 50
      g.fillStyle = `rgba(${v + 20 | 0},${v | 0},${v * 0.6 | 0},0.35)`
      g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2)
    }
  }
  const soilTex = new T.CanvasTexture(soilCv)
  soilTex.colorSpace = T.SRGBColorSpace
  const bedMat = new T.MeshLambertMaterial({ map: soilTex })
  const frameMat = new T.MeshLambertMaterial({ color: '#5d4a36' })
  const cols = 6, rows = 2
  for (let rr = 0; rr < rows; rr++)
    for (let c = 0; c < cols; c++) {
      const x = x0 + (x1 - x0) * 0.12 + c * ((x1 - x0) * 0.76 / (cols - 1))
      const z = z0 + (z1 - z0) * 0.22 + rr * ((z1 - z0) * 0.56)
      const y = WF.groundHeight(x, z)
      const frame = new T.Mesh(new T.BoxGeometry(4.6, 0.42, 4.6), frameMat)
      frame.position.set(x, y + 0.21, z)
      frame.castShadow = true
      const bed = new T.Mesh(new T.BoxGeometry(4.1, 0.38, 4.1), bedMat)
      bed.position.set(x, y + 0.31, z)
      group.add(frame, bed)
      beds.push({ x, z, y: y + 0.5, mesh: bed })
    }

  // ---- lighting: upstream forest scene recipe, softened for mobile ----
  const hemi = new T.HemisphereLight(0xeaf3ff, 0x7d9070, 1.35)
  scene.add(hemi)
  const sun = new T.DirectionalLight(0xfff3dd, 3.4)
  sun.position.set(-1.35 * r, 1.45 * r, -0.45 * r)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.bias = -0.00027
  sun.shadow.normalBias = 0.03
  const w = r * 1.1
  Object.assign(sun.shadow.camera, { left: -w, right: w, top: w, bottom: -w, near: r * 0.05, far: r * 5 + 60 })
  sun.shadow.camera.updateProjectionMatrix()
  scene.add(sun)

  scene.background = new T.Color(0xd5e4eb)
  scene.fog = new T.Fog(0xd5e4eb, r * 0.8, r * 3.4)

  return {
    group, zoneMeshes, beds, forest, grass, entranceCover, site: plan.site, radius: r,
    bgModels: models.filter(Boolean),
    bgModelIds: modelIds,
    updateGrass: (camera, t, wind) => grass.update(camera, t, wind),
    groundHeight: WF.groundHeight,
  }
}

// rewrite instance matrices so background trees sit on the terrain
function applyForestHeights(forest, instances) {
  const m = new T.Matrix4(), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3()
  let idx = 0
  const perModel = new Map()
  for (const inst of instances) {
    if (!perModel.has(inst.model)) perModel.set(inst.model, [])
    perModel.get(inst.model).push(inst)
  }
  for (const batch of forest.batches) {
    const list = batch.instances ?? []
    for (const mesh of batch.draws) {
      if (!mesh.isInstancedMesh) continue
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m)
        m.decompose(p, q, s)
        p.y = WF.groundHeight(p.x, p.z) - 0.05
        m.compose(p, q, s)
        mesh.setMatrixAt(i, m)
      }
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}

export function zoneAt(x, z, unlocked) {
  for (const zn of ZONES) {
    const { x0, z0, x1, z1 } = zn.rect
    if (x >= x0 && x <= x1 && z >= z0 && z <= z1)
      return unlocked.includes(zn.id) ? zn : null
  }
  return null
}

export function inNursery(x, z) {
  const { x0, z0, x1, z1 } = NURSERY.rect
  return x >= x0 && x <= x1 && z >= z0 && z <= z1
}

const GROUND_TINTS = ['#ffffff', '#f4fff0', '#ffe8c8', '#e8edf0']
export function tintGround(k, f) {
  const a = new T.Color(GROUND_TINTS[k])
  const b = new T.Color(GROUND_TINTS[(k + 1) % 4])
  return a.lerp(b, f)
}
