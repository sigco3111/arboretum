import { parkPlan, selectTransplant, zonePull } from './park-plan.js'
import { createParkMarker } from './park-marker.js'
import { createVisitorCamera } from './visitor-camera.js'
import { getHealth, nurseryIssue, careTree } from './forest-health.js'
import { createSeasonParticles } from './season-particles.js'
import { PILOT_ZONE, BUTTERFLY, CROW, wildlifeName, butterflyHabitat, crowHabitat, habitatStatus, seasonalHabitat, SQUIRREL, squirrelHabitat } from './ecology-rules.js'
import { createEcologyView, createHabitatView } from './ecology-view.js'
import { weatherAt, recentRain } from './weather.js'
import { buildWeatherView } from './weather-view.js'
// 수목원 v0.1 — bootstrap, camera, loop.
import * as T from 'three'
import { SPECIES, Grove, buildModel, STAGE_DAYS, applySeasonTo, seasonEntries, applyImpostorSeason } from './trees.js'
import { buildWorld, zoneAt, ZONES, NURSERY, PATHS, ENTRANCE, tintGround, PLOT } from './world.js'
import { groundHeight } from './world-forest.js'
import {
  state, spec, zone, seasonOf, seasonBlend, tick, autoTick, visitorCapacity, visitorVisit, visitorInterval, collectAdmission, premiumDemand, zoneAppeal,
  applySave, DAY_SECONDS, takeSeedling, plantSeed, checkCompRewards, recordWildlife, noteAttendance,
} from './sim.js'
import { VisitorSystem } from './visitors.js'
import { loadScaled } from './assets.js'
import * as UI from './ui.js'
import { createSaveStore, downloadSave, parseSaveFile } from './save-files.js'

const PARAMS = new URLSearchParams(location.search)
const TEST = PARAMS.has('test')
const CLOSE = PARAMS.get('close')
const DAY_OVERRIDE = PARAMS.get('day')
const SHEET = PARAMS.get('sheet')
const STATS = PARAMS.has('stats')

// ---------- renderer ----------
const renderer = new T.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
document.getElementById('scene').appendChild(renderer.domElement)
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(55, innerWidth / innerHeight, 0.5, 2000)
const follow = createVisitorCamera(camera)
const weatherView = buildWeatherView(scene)
const WHITE_GROUND = new T.Color(1, 1, 1)
const habitatView = createHabitatView(scene)
const seasonParticles = createSeasonParticles(scene)

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

// ---------- camera controls ----------
const cam = { tx: 0, tz: 60, fx: 0, fz: 60, yaw: 0.0, pitch: 0.5, dist: 70 }
function updateCamera(dt) {
  const k = Math.min(1, dt * 6)
  cam.fx += (cam.tx - cam.fx) * k
  cam.fz += (cam.tz - cam.fz) * k
  const y = Math.sin(cam.pitch) * cam.dist + groundHeight(cam.fx, cam.fz)
  const r = Math.cos(cam.pitch) * cam.dist
  camera.position.set(cam.fx + Math.sin(cam.yaw) * r, y, cam.fz + Math.cos(cam.yaw) * r)
  camera.lookAt(cam.fx, groundHeight(cam.fx, cam.fz), cam.fz)
}
{
  const el = renderer.domElement
  const pointers = new Map()
  let downAt = 0, moved = 0, pinch0 = 0, dist0 = 0, ang0 = 0, yaw0 = 0, cy0 = 0, pitch0 = 0
  const clampCamTarget = () => {
    const lim = world ? world.radius * 1.2 : 400
    cam.tx = Math.max(-lim, Math.min(lim, cam.tx))
    cam.tz = Math.max(-lim, Math.min(lim, cam.tz))
  }
  // touch scheme (map-standard): 1 finger pans, pinch zooms,
  // two-finger twist rotates, two-finger vertical drag tilts
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointers.size >= 2 || !world || follow.target) return
    try { el.setPointerCapture(e.pointerId) } catch {}
    pointers.set(e.pointerId, [e.clientX, e.clientY])
    if (pointers.size === 1) { downAt = performance.now(); moved = 0 }
    if (pointers.size === 2) {
      moved = Math.max(15, moved)
      const [a, b] = [...pointers.values()]
      pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); dist0 = cam.dist
      ang0 = Math.atan2(b[1] - a[1], b[0] - a[0]); yaw0 = cam.yaw
      cy0 = (a[1] + b[1]) / 2; pitch0 = cam.pitch
    }
  })
  el.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return
    const prev = pointers.get(e.pointerId)
    pointers.set(e.pointerId, [e.clientX, e.clientY])
    if (pointers.size === 1) {
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1]
      moved += Math.abs(dx) + Math.abs(dy)
      if (e.pointerType === 'mouse' && !e.shiftKey) {
        cam.yaw -= dx * 0.006
        cam.pitch = Math.max(0.25, Math.min(1.25, cam.pitch + dy * 0.004))
        return
      }
      // world units per pixel at the target distance (fov 55° ≈ 1.04 factor)
      const wpp = (cam.dist * 1.04) / el.clientHeight
      cam.tx -= wpp * (dx * Math.cos(cam.yaw) + dy * Math.sin(cam.yaw))
      cam.tz -= wpp * (-dx * Math.sin(cam.yaw) + dy * Math.cos(cam.yaw))
      clampCamTarget()
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      const d = Math.hypot(a[0] - b[0], a[1] - b[1])
      cam.dist = Math.max(18, Math.min(340, dist0 * (pinch0 / Math.max(1, d))))
      cam.yaw = yaw0 - (Math.atan2(b[1] - a[1], b[0] - a[0]) - ang0)
      cam.pitch = Math.max(0.25, Math.min(1.25, pitch0 + ((a[1] + b[1]) / 2 - cy0) * 0.004))
      moved += 2
    }
  })
  const cancelPointer = (e) => {
    if (pointers.delete(e.pointerId)) moved = Math.max(15, moved)
  }
  el.addEventListener('pointercancel', cancelPointer)
  el.addEventListener('lostpointercapture', cancelPointer)
  const ray = new T.Raycaster()
  el.addEventListener('pointerup', (e) => {
    if (!pointers.delete(e.pointerId)) return
    if (pointers.size || performance.now() - downAt > 500 || moved > 14) return
    const nx = (e.clientX / innerWidth) * 2 - 1
    const ny = -(e.clientY / innerHeight) * 2 + 1
    ray.setFromCamera({ x: nx, y: ny }, camera)
    const ground = world.group.getObjectByName('Ground')
    const hits = ground ? ray.intersectObject(ground) : []
    const pt = hits.length
      ? hits[0].point
      : ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3())
    if (!pt) return
    const pk = UI.getPlaceTarget()
    if (pk) { tryPlaceAt(pk, pt.x, pt.z); return }
    const lim = world.radius * 1.2
    cam.tx = Math.max(-lim, Math.min(lim, pt.x))
    cam.tz = Math.max(-lim, Math.min(lim, pt.z))
  })
  el.addEventListener('wheel', (e) => {
    if (!follow.target) cam.dist = Math.max(18, Math.min(340, cam.dist + e.deltaY * 0.12))
  }, { passive: true })
}

// ---------- module state filled by boot ----------
let world, grove, nurseryGrove, visitors, ecology
const saves = createSaveStore(UI.showSaveStatus)
function autosave() { if (!TEST) saves.save(grove) }

function refreshNursery() {
  const want = new Map(state.nursery.map((n) => [n.slot, n]))
  for (const rec of [...nurseryGrove.trees]) {
    if (!want.has(rec.nurserySlot)) {
      const slot = nurseryGrove.slots.get(rec.spec.id + '|' + rec.stage)
      slot.records.splice(rec.slotIdx, 1)
      nurseryGrove._flush(slot)
      nurseryGrove.trees.splice(nurseryGrove.trees.indexOf(rec), 1)
    }
  }
  for (const [slotIdx, n] of want) {
    let rec = nurseryGrove.trees.find((t) => t.nurserySlot === slotIdx)
    const bed = world.beds[slotIdx]
    const stage = Math.min(1, Math.floor(n.growth))
    const model = nurseryGrove.slots.get(n.spec.id + '|' + stage)?.model ?? null
    if (!rec) {
      rec = nurseryGrove.add(n.spec, stage, bed.x, bed.z, state.day)
      rec.nurserySlot = slotIdx
      rec.y = bed.y
      rec.scale = 1
    } else if (rec.stage !== stage) nurseryGrove.setStage(rec, stage)
    // visual height target: 0.5m seedling growing to ~3.2m at 완성
    const slot2 = nurseryGrove.slots.get(rec.spec.id + '|' + rec.stage)
    const modelH = slot2?.model.height || 2
    const target = Math.min(3.4, 0.5 + n.growth * 1.4) / modelH
    rec.scale += (target - rec.scale) * 0.2
    nurseryGrove._writeMatrix(slot2, rec.slotIdx, rec)
    slot2.meshes.forEach((m) => (m.instanceMatrix.needsUpdate = true))
  }
}

function tickGrowth() {
  for (const rec of grove.trees) {
    if (rec.dead) continue
    const age = state.day - rec.plantedDay
    const stage = age < STAGE_DAYS[0] ? 0 : age < STAGE_DAYS[0] + STAGE_DAYS[1] ? 1 : 2
    if (stage !== rec.stage) {
      grove.setStage(rec, stage)
      if (stage === 2) UI.toast(`${rec.spec.ko}가 성목이 되었습니다`)
      UI.rerenderIfOpen()
    }
  }
}

function addBuilding(kind, pos) {
  // Kenney Fantasy Town Kit market stalls (CC0, asset library)
  // pos: {x,z} chosen by the player, or true/undefined for legacy entrance spots
  const side = kind === 'shop' ? -1 : 1
  const x = pos && pos.x !== undefined ? pos.x : ENTRANCE.x + side * 10
  const z = pos && pos.x !== undefined ? pos.z : ENTRANCE.z - 12
  state.buildings[kind] = { x, z }
  loadScaled(kind === 'shop' ? 'stallRed' : 'stallGreen', 3.2).then((g) => {
    g.position.set(x, groundHeight(x, z), z)
    g.rotation.y = Math.PI // face the trail
    scene.add(g)
  })
}
// facility placement: near the trail, inside the plot, clear of zones/nursery
function tryPlaceAt(kind, x, z) {
  const cost = kind === 'shop' ? 6000 : 15000
  const ko = kind === 'shop' ? '매점을' : '카페를'
  if (Math.hypot(x, z) > world.radius * 1.05) return UI.toast('수목원 안쪽에 놓아 주세요')
  if (zoneAt(x, z, state.unlockedZones)) return UI.toast('구역 안에는 놓을 수 없습니다')
  const nr = NURSERY.rect
  if (x > nr.x0 - 4 && x < nr.x1 + 4 && z > nr.z0 - 4 && z < nr.z1 + 4)
    return UI.toast('묘목장에는 놓을 수 없습니다')
  if (!PATHS.trail.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 18))
    return UI.toast('손님이 다니는 산책로 근처에 놓아 주세요')
  if (state.money < cost) { UI.setPlaceMode(null); return UI.toast('자금이 부족합니다') }
  state.money -= cost
  addBuilding(kind, { x, z })
  UI.setPlaceMode(null)
  UI.toast(`${ko} 지었습니다`)
  autosave()
  UI.rerenderIfOpen()
}
function addDonationBox(zoneId) {
  const z = ZONES.find((x) => x.id === zoneId)
  const cx = (z.rect.x0 + z.rect.x1) / 2, cz = (z.rect.z0 + z.rect.z1) / 2
  loadScaled('sign', 1.6).then((g) => {
    g.position.set(cx, groundHeight(cx, cz), cz)
    g.rotation.y = Math.random() * 0.6 - 0.3
    scene.add(g)
  })
}

// benches along the zone clearing edges (Kenney stall bench); positions are
// registered so visitors can sit on them
const BENCHES = {}
function addBenches(zoneId) {
  const z = ZONES.find((x) => x.id === zoneId)
  const { x0, z0, x1, z1 } = z.rect
  BENCHES[zoneId] = BENCHES[zoneId] || []
  for (const [fx, fz] of [[0.25, 0.12], [0.75, 0.88]]) {
    const x = x0 + (x1 - x0) * fx, zz = z0 + (z1 - z0) * fz
    const yaw = Math.random() * Math.PI
    BENCHES[zoneId].push({ x, z: zz, yaw })
    loadScaled('bench.gltf', 0.95).then((g) => {
      g.position.set(x, groundHeight(x, zz), zz)
      g.rotation.y = yaw
      scene.add(g)
    })
  }
}


let marker, planKey, planCache
function currentPlan() {
  const key=[grove.trees.length,state.unlockedZones.join(''),state.unlockedSpecies.join(','),JSON.stringify(state.quietZones)].join('|')
  if (planKey!==key) {
    planKey=key
    planCache=parkPlan({zones:ZONES,trees:grove.trees,trail:PATHS.trail,obstacles:Object.values(BENCHES).flat(),radius:world.radius,
      unlockedZones:state.unlockedZones,unlockedSpecies:state.unlockedSpecies,species:SPECIES,quietZones:state.quietZones})
  }
  return planCache
}
function focusPark(x,z) {
  stopFollow()
  cam.tx=x; cam.tz=z; cam.dist=innerWidth<600 ? 35 : 26; cam.pitch=.59
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { cam.fx=x; cam.fz=z }
}
function previewSite(id) {
  const target=currentPlan().find(p=>p.zone.id===id)
  if (!target) return
  if (!target.suggested || !target.site) {
    marker.clear()
    const r=target.zone.rect
    return focusPark((r.x0+r.x1)/2,(r.z0+r.z1)/2)
  }
  UI.setPlaceMode(null)
  marker.show({...target.site,id},spec(target.suggested),false)
  focusPark(target.site.x,target.site.z)
}
function plantFromNursery(n) {
  if (!state.nursery.includes(n) || n.growth<2) return false
  const target=selectTransplant(currentPlan(),n.spec.id)
  if (!target) { UI.toast('열린 구역에 이식할 자리가 없어요. 묘목은 그대로 남아 있습니다.'); return false }
  const {zone:zn,site:{x,z}}=target
  const before=visitorCapacity(grove.trees)
  // A finished nursery tree starts as a young tree, not from seed again.
  const rec=grove.add(n.spec,1,x,z,state.day-STAGE_DAYS[0])
  rec.zoneId=zn.id
  rec.y=groundHeight(x,z)
  grove._flush(rec.slot)
  takeSeedling(n)
  state.stats.planted++
  const after=visitorCapacity(grove.trees)
  UI.setPlaceMode(null)
  marker.show({x,z},n.spec,true)
  focusPark(x,z)
  UI.toast(`${zn.ko}에 ${n.spec.ko} 이식 완료${target.quiet ? ' · 조용한 서식지' : after>before ? ` · 동시 방문 수요 ${before} → ${after}명` : ' · 이 구역의 산책 매력이 올랐어요'}`)
  refreshNursery()
  autosave()
  return true
}

// ---------- thumbnails ----------
function makeThumb(entry) {
  const rt = new T.WebGLRenderTarget(128, 128)
  const sc = new T.Scene()
  sc.background = new T.Color('#f7f3ea')
  sc.add(new T.HemisphereLight(0xffffff, 0x889977, 1.5))
  const d = new T.DirectionalLight(0xffffff, 1.6)
  d.position.set(3, 5, 4)
  sc.add(d)
  sc.add(entry.tree)
  const h = entry.height
  const c = new T.PerspectiveCamera(35, 1, 0.1, 500)
  c.position.set(h * 1.15, h * 0.72, h * 1.15)
  c.lookAt(0, h * 0.48, 0)
  renderer.setRenderTarget(rt)
  renderer.render(sc, c)
  const px = new Uint8Array(128 * 128 * 4)
  renderer.readRenderTargetPixels(rt, 0, 0, 128, 128, px)
  renderer.setRenderTarget(null)
  sc.remove(entry.tree)
  rt.dispose()
  const cv = document.createElement('canvas')
  cv.width = cv.height = 128
  const g = cv.getContext('2d')
  const img = g.createImageData(128, 128)
  for (let y = 0; y < 128; y++)
    img.data.set(px.subarray((127 - y) * 128 * 4, (128 - y) * 128 * 4), y * 128 * 4)
  g.putImageData(img, 0, 0)
  return cv.toDataURL()
}

// ---------- boot ----------
const loadFill = document.getElementById('load-fill')
const loadMsg = document.getElementById('load-msg')
const nextFrame = () => new Promise((r) => requestAnimationFrame(r))

async function boot() {
  loadMsg.textContent = '숲을 만드는 중…'
  await nextFrame()
  world = buildWorld(scene, renderer)
  grove = new Grove(scene, true)
  nurseryGrove = new Grove(scene)
  visitors = new VisitorSystem(scene, PATHS.trail, ENTRANCE, BENCHES)
  if (TEST) window.__vis = visitors
  world.bgSeason = seasonEntries(world.bgModels)
  world.bgSeasonById = new Map(world.bgModelIds.map((id, i) => [id, world.bgSeason[i]]))
  for (const z of ZONES) addBenches(z.id)
  cam.tx = cam.fx = ENTRANCE.x
  cam.tz = cam.fz = ENTRANCE.z - world.radius * 0.25
  loadFill.style.width = '8%'

  let done = 0
  const total = SPECIES.length * 3
  for (const s of SPECIES)
    for (let st = 0; st < 3; st++) {
      buildModel(s, st)
      done++
      loadFill.style.width = Math.round(8 + (done / total) * 82) + '%'
      loadMsg.textContent = `${s.ko} ${['묘목', '어린나무', '성목'][st]} 준비 중…`
      await nextFrame()
    }
  loadMsg.textContent = '도감 그림을 그리는 중…'
  await nextFrame()
  for (const s of SPECIES) UI.thumbs.set(s.id, makeThumb(buildModel(s, 2)))
  loadFill.style.width = '100%'

  const data = TEST ? null : saves.read()
  if (data) {
    const { trees, nursery } = applySave(data)
    for (const t of trees) {
      const rec = grove.add(spec(t.spec), t.stage, t.x, t.z, t.plantedDay)
      rec.zoneId = t.zoneId
      rec.y = groundHeight(t.x, t.z)
      if (t.vitality !== undefined) rec.vitality = t.vitality
      if (t.risk) rec.risk = true
      if (t.careDay !== undefined) rec.careDay = t.careDay
      if (t.dead) {
        rec.dead = true
        rec.deadDay = t.deadDay ?? 0
        rec.keptHabitat = !!t.keptHabitat
        grove.setCondition(rec, 'dead')
      }
      grove._flush(rec.slot)
    }
    for (const n of nursery) {
      const s = spec(n.spec)
      state.nursery.push({ slot: n.slot, spec: s, grade: n.grade, growth: n.growth, moist: n.moist, pest: n.pest || 0 })
    }
    if (state.buildings.shop) addBuilding('shop', state.buildings.shop)
    if (state.buildings.cafe) addBuilding('cafe', state.buildings.cafe)
    for (const [id, on] of Object.entries(state.donationBoxes)) if (on) addDonationBox(id)
    refreshNursery()
  }

  marker=createParkMarker(scene,camera)
  UI.initUI({
    grove,
    beds: world.beds,
    actions: {
      currentPlan,
      previewSite,
      clearSitePreview: () => { if (marker.previewedZone()) marker.clear() },
      plantFromNursery,
      refreshNursery,
      careTree: (id) => {
        const rec = grove.trees.find((t) => t.id === id)
        if (!careTree(state, rec)) return false
        UI.toast(`${rec.spec.ko}를 돌봤습니다`)
        autosave()
        return true
      },
      keepSnag: (id) => {
        const rec = grove.trees.find((t) => t.id === id && t.dead)
        if (!rec || rec.keptHabitat) return false
        rec.keptHabitat = true
        UI.toast(`${rec.spec.ko} 고목을 서식지로 보존합니다`)
        autosave()
        return true
      },
      clearSnag: (id) => {
        const rec = grove.trees.find((t) => t.id === id && t.dead)
        if (!rec) return false
        const { x, z, zoneId } = rec
        grove.remove(rec)
        const plan = currentPlan().find((p) => p.zone.id === zoneId)
        const s = plan?.suggested && spec(plan.suggested)
        UI.setPlaceMode(null)
        marker.clear()
        focusPark(x, z)
        UI.toast(s ? `고목을 치웠습니다. ${zone(zoneId).ko} 추천 수종: ${s.ko}` : '고목을 치웠습니다')
        autosave()
        return true
      },
      addBuilding,
      addDonationBox,
      unlockZone: () => {},
      save: autosave,
      startFollow,
      stopFollow,
      saveFiles: TEST ? null : {
        download: () => downloadSave(grove),
        parse: text => parseSaveFile(text, world.beds.length, world.radius),
        replace: saves.replace,
      },
    },
  })

  document.getElementById('loading').style.display = 'none'
  const pilot = TEST && PARAMS.has('ecology')
  if (TEST && !pilot) testScenario()
  if (pilot) {
    const z = ZONES.find(zn => zn.id === PILOT_ZONE)
    const x = (z.rect.x0 + z.rect.x1) / 2, zz = (z.rect.z0 + z.rect.z1) / 2
    const rec = grove.add(spec('cherry'), 2, x, zz, -35)
    rec.zoneId = z.id; rec.y = groundHeight(x, zz); grove._flush(rec.slot)
    cam.tx = cam.fx = x; cam.tz = cam.fz = zz; cam.dist = 17; cam.pitch = 0.37
    if (PARAMS.has('health')) {
      state.forestHealth.A = {score:68,issue:'storm',careDay:-1}
      state.speed=0
      state.unlockedSpecies.push('cherry')
      const n=plantSeed(0,'cherry'); n.moist=.17; n.pest=.6
      refreshNursery()
    }
    if (PARAMS.has('eagle')) { cam.dist = 47; cam.pitch = .44; cam.tz = cam.fz = zz - 5 }
    if (PARAMS.has('habitat') || PARAMS.has('squirrel')) {
      if (PARAMS.has('squirrel')) state.quietZones[z.id] = true;
      const tree = grove.add(spec('oak'), 2, x + 5, zz - 2, -35)
      tree.zoneId = z.id; tree.y = groundHeight(tree.x, tree.z); grove._flush(tree.slot)
    }
    if (PARAMS.has('snag')) {
      state.speed = 0
      const atRisk = grove.add(spec('oak'), 2, x + 7, zz + 4, -35)
      atRisk.zoneId = z.id; atRisk.y = groundHeight(atRisk.x, atRisk.z)
      atRisk.vitality = 36; atRisk.risk = true
      grove._flush(atRisk.slot)
      const snag = grove.add(spec('birch'), 2, x - 7, zz - 4, -35)
      snag.zoneId = z.id; snag.y = groundHeight(snag.x, snag.z)
      snag.dead = true; snag.vitality = 0; snag.deadDay = Math.floor(state.day)
      grove.setCondition(snag, 'dead')
    }
  }
  ecology = createEcologyView(scene, camera, (id, zoneId) => {
    if (!recordWildlife(id, zoneId)) { UI.toast('이미 도감에 기록했습니다'); return }
    autosave()
    UI.toast(`${wildlifeName[id]} 관찰을 생태 도감에 기록했습니다`)
    UI.openCompendium()
  })
  if (CLOSE) {
    const [cx, cz] = CLOSE.split(',').map(Number)
    cam.tx = cam.fx = cx; cam.tz = cam.fz = cz
    cam.dist = Number(PARAMS.get('dist') || 26); cam.pitch = 0.42
  }
  if (PARAMS.get('focus') === 'nursery') {
    const { x0, z0, x1, z1 } = NURSERY.rect
    cam.tx = cam.fx = (x0 + x1) / 2; cam.tz = cam.fz = (z0 + z1) / 2
    cam.dist = Number(PARAMS.get('dist') || 30); cam.pitch = 0.5
  }
  if (PARAMS.get('focus') === 'gate') {
    cam.tx = cam.fx = ENTRANCE.x; cam.tz = cam.fz = ENTRANCE.z - 8
    cam.dist = Number(PARAMS.get('dist') || 26); cam.pitch = 0.35
  }
  if (TEST && PARAMS.has('health') && PARAMS.has('insects'))
    state.forestHealth.A.issue = 'insects'
  if (DAY_OVERRIDE !== null) state.day = Number(DAY_OVERRIDE)
  if (TEST && PARAMS.has('plant')) setTimeout(() => {
    const n=state.nursery.find(x=>x.growth>=2)
    if (n) plantFromNursery(n)
  },1200)
  if (PARAMS.has('lineup')) {
    // asset-review hook: one of each visitor model in a row at the gate
    const { VISITOR_MODELS, loadScaledWithAnims } = await import('./assets.js')
    for (let i = 0; i < VISITOR_MODELS.length; i++) {
      const { obj } = await loadScaledWithAnims(VISITOR_MODELS[i], 1.6)
      obj.position.set(ENTRANCE.x - 2.3 + i * 1.15, 0, ENTRANCE.z - 6)
      obj.position.y = groundHeight(obj.position.x, obj.position.z)
      scene.add(obj)
    }
    cam.tx = cam.fx = ENTRANCE.x; cam.tz = cam.fz = ENTRANCE.z - 6
    cam.dist = 15; cam.pitch = 0.14
  }
  if (SHEET) setTimeout(() => {
    ({ plant: document.getElementById('nav-plant'), comp: document.getElementById('nav-comp'), mgmt: document.getElementById('nav-mgmt'), park: document.getElementById('nav-park') })[SHEET]?.click()
  }, 800)
  if (TEST) {
    UI.showSaveStatus('test')
    for (const b of document.querySelectorAll('#speed button')) b.classList.toggle('on', Number(b.dataset.s) === state.speed)
  }
  else {
    autosave()
    setInterval(autosave, 15_000)
    document.addEventListener('visibilitychange', () => { if (document.hidden) autosave() })
    addEventListener('pagehide', autosave)
  }
  loop()
}

function testScenario() {
  state.money = 90000
  state.unlockedZones.push('B', 'C')
  state.unlockedSpecies = SPECIES.map((s) => s.id)
  const pick = ['oak', 'maple', 'cherry', 'birch', 'spruce', 'rmaple', 'pine', 'ash', 'gum', 'apple']
  let i = 0
  for (const z of ZONES) {
    const { x0, z0, x1, z1 } = z.rect
    const n = z.id === 'C' ? 3 : 4
    for (let k = 0; k < n; k++) {
      const x = x0 + (x1 - x0) * (0.2 + 0.6 * ((k * 0.37 + 0.13) % 1))
      const zz = z0 + (z1 - z0) * (0.2 + 0.6 * ((k * 0.53 + 0.29) % 1))
      const s = spec(pick[i++ % pick.length])
      const stage = i % 3
      const rec = grove.add(s, stage, x, zz, state.day - (stage === 2 ? 25 : 2))
      rec.zoneId = z.id
      rec.y = groundHeight(x, zz)
      grove._flush(rec.slot)
    }
  }
  plantSeed(0, 'cherry'); plantSeed(1, 'gum'); plantSeed(2, 'maple')
  state.nursery.forEach((n, idx) => { n.growth = [2, 1.4, 0.6][idx]; n.grade = [2, 1, 0][idx] })
  refreshNursery()
  state.speed = 3
  state.day = 14
  addBuilding('shop'); state.buildings.shop = true
  addDonationBox('A'); state.donationBoxes.A = true
  for (let k = 0; k < 8; k++) spawnVisitor()
}

function stopFollow(reason) {
  if (!follow.target) return
  follow.stop()
  UI.showVisitorFollow(null)
  if (reason === 'departed') UI.toast('따라가던 방문객이 관람을 마쳤습니다. 지도 시점으로 돌아왔어요.')
}
function startFollow(view, advance = false) {
  const active = visitors.list.filter(v => !v.done)
  if (!active.length) {
    UI.toast(state.speed === 0 ? '방문객이 없어요. 시간 배속을 켜고 조금 기다려 보세요.' : '방문객이 도착하면 따라갈 수 있어요.')
    return
  }
  const i = active.indexOf(follow.target)
  const target = active[i === -1 ? 0 : (i + (advance ? 1 : 0)) % active.length]
  UI.setPlaceMode(null)
  follow.start(target, view)
  UI.showVisitorFollow({ mode: follow.mode, id: target.id, canAdvance: active.length > 1 })
}

// ---------- visitors ----------
let spawnTimer = 0, spawnPending = false, lastAdmission
function spawnVisitor() {
  const price = state.admission, premiumPrice = state.premiumTicket
  const open = ZONES.filter((z) => state.unlockedZones.includes(z.id) && !state.quietZones[z.id] && (!z.premium || Math.random() < premiumDemand(grove.trees)))
  const pick=(zones)=>{
    const weighted=zones.map(z=>zonePull(grove.trees,z.id,seasonOf(state.day)))
    let r=Math.random()*weighted.reduce((a,b)=>a+b,0)
    return zones.find((_,i)=>(r-=weighted[i])<0) || zones.at(-1)
  }
  const picks = open.length ? [pick(open)] : []
  if (open.length > 1 && Math.random() < 0.5) {
    const other = open.filter((z) => z !== picks[0])
    picks.push(pick(other))
  }
  return visitors.spawn(picks).then(v => { if (v) { v.premiumPrice = premiumPrice; collectAdmission(price) } })
}
function tickVisitorFlow(dt, weather) {
  const cap = visitorCapacity(grove.trees, weather.kind)
  const dayFrac = state.day % 1
  const open = dayFrac > 0.15 && dayFrac < 0.85
  if (lastAdmission !== state.admission) {
    lastAdmission = state.admission
    spawnTimer = visitorInterval(cap, weather.kind, 0) * .5
  }
  if (open && state.speed > 0) {
    spawnTimer -= dt
    if (!spawnPending && visitors.list.length < cap && spawnTimer <= 0) {
      spawnPending = true
      spawnVisitor().finally(() => { spawnPending = false })
      spawnTimer = visitorInterval(cap, weather.kind)
    }
  }
  visitors.update(dt)
  if (follow.target?.done) stopFollow('departed')
  else if (follow.target) UI.showVisitorFollow({ mode: follow.mode, id: follow.target.id, canAdvance: visitors.list.length > 1 })
  for (const v of visitors.drainFinished()) {
    const { spend, sat, gate } = visitorVisit(grove.trees, v.visited, weather.kind, v.premiumPrice)
    noteAttendance('gate',gate)
    state.money += spend
    state.totalEarned += spend
    state.totalVisitors++
    state.satAvg = state.satAvg == null ? sat : state.satAvg * 0.85 + sat * 0.15
    state.reputation = Math.max(0, Math.min(100, state.reputation + (sat - 55) * 0.045))
  }
}

// ---------- visitor reaction bubbles ----------
const bubbles = []
const BUBBLE_V = new T.Vector3()
function makeBubble(ch, color) {
  const el = document.createElement('div')
  el.className = 'bubble'
  el.textContent = ch
  el.style.color = color
  document.getElementById('bubbles').appendChild(el)
  return el
}

// ---------- main loop ----------
let last = performance.now()
let windT = 0
let nextHabitatReview = 0
function loop() {
  requestAnimationFrame(loop)
  const now = performance.now()
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  const sdt = dt * state.speed * (TEST && PARAMS.has('turbo') ? 12 : 1)

  const dtDays = sdt / DAY_SECONDS
  if (state.speed > 0) {
    const lastEcologyDay = state.lastEcologyDay
    const events = tick(dtDays, grove.trees)
    const newEcologyDay = lastEcologyDay !== state.lastEcologyDay
    let treeAlert = false
    for (const ev of events) {
      if (ev.type === 'grade') UI.toast(`${ev.n.spec.ko} 묘목이 ${['일반', '우수', '최고급'][ev.n.grade]} 등급이 되었습니다`)
      else if (ev.type === 'ready') UI.toast(`${ev.n.spec.ko} 묘목이 다 자랐습니다 — 정원에 옮겨심거나 판매하세요`)
      else if (ev.type === 'order') UI.toast(`새 주문: ${spec(ev.o.specId).ko} ${ev.o.qty}개 · 보상 ${ev.o.reward.toLocaleString()}원`)
      else if (ev.type === 'expired') UI.toast(`주문 하나가 기한 만료로 사라졌습니다`)
      else if (ev.type === 'risk') { UI.toast(`${zone(ev.rec.zoneId).ko}의 ${ev.rec.spec.ko}가 고사 위험입니다 · 수목원 현황에서 돌봐 주세요`); treeAlert = true }
      else if (ev.type === 'dead') {
        planKey = null
        treeAlert = true
        grove.setCondition(ev.rec, 'dead')
        UI.toast(`${ev.rec.spec.ko}가 고사해 고목으로 남았습니다`)
      }
    }
    if (treeAlert) autosave()
    if (newEcologyDay) UI.refreshForestSheets()
    tickGrowth()
    for (const r of checkCompRewards())
      UI.toast(`도감 ${r.label} 보상 +${r.money.toLocaleString()}원${r.rep ? ` · 평판 +${r.rep}` : ''}${r.title ? ` · 칭호 '${r.title}'` : ''}`)
    const did = autoTick(currentPlan, world.beds)
    if (events.length || did.length) UI.rerenderNursery()
    for (const d of did) UI.toast('[위임] ' + d)
    if (did.length) { refreshNursery(); autosave() }
    refreshNursery()
  }
  const weather = weatherAt(state.day)
  tickVisitorFlow(sdt, weather)
  // zone reactions: appeal decides ♡ or a grey grumble over the visitor's head
  for (const { v, zoneId } of visitors.drainReactions()) {
    noteAttendance('zone',zoneId)
    const a = zoneAppeal(zoneId, grove.trees)
    if (a >= 4) { visitors.react(v, 'yes'); bubbles.push({ v, el: makeBubble('♥', '#e2607a'), until: now + 2500 }) }
    else if (a <= 1.5) { visitors.react(v, 'no'); bubbles.push({ v, el: makeBubble('…', '#8a8f98'), until: now + 2500 }) }
  }
  // project bubbles above heads
  for (const b of [...bubbles]) {
    if (now > b.until || b.v.done) { b.el.remove(); bubbles.splice(bubbles.indexOf(b), 1); continue }
    b.v.mesh.getWorldPosition(BUBBLE_V)
    BUBBLE_V.y += 2.1
    BUBBLE_V.project(camera)
    if (BUBBLE_V.z > 1) { b.el.style.opacity = '0'; continue }
    b.el.style.opacity = '1'
    b.el.style.transform = `translate(${((BUBBLE_V.x * 0.5 + 0.5) * innerWidth) | 0}px, ${((-BUBBLE_V.y * 0.5 + 0.5) * innerHeight) | 0}px) translate(-50%,-100%)`
  }

  const k = seasonOf(state.day)
  const f = seasonBlend(state.day)
  grove.applySeason(k, f)
  nurseryGrove.applySeason(k, f)
  if (world.bgSeason) applySeasonTo(world.bgSeason, k, f)
  if (world.bgSeasonById) applyImpostorSeason(world.forest, world.bgSeasonById, k, f)
  const ground = world.group.getObjectByName('Ground')
  if (ground) {
    ground.material.color = tintGround(k, f).lerp(WHITE_GROUND, weather.snow * 0.95)
    ground.material.userData.snow.value = weather.snow
    ground.material.userData.wet.value = Number(weather.kind === 'rain')
  }
  world.grass.userData.snow = weather.snow

  // fog breathes with camera distance so overviews stay readable
  const fogF = Math.max(0.6, cam.dist / 110)
  scene.fog.near = world.radius * 0.75 * fogF
  scene.fog.far = world.radius * 3.2 * fogF

  windT += dt
  const gust = 0.55 + 0.25 * Math.sin(windT * 0.23) + 0.12 * Math.sin(windT * 0.71)
  grove.updateWind(windT, gust)
  nurseryGrove.updateWind(windT, gust)
  world.forest.updateWind?.(windT, gust * 0.8)
  world.forest.updateLOD?.(camera)
  world.updateGrass(camera, windT, gust)

  if (!follow.target && PARAMS.get('focus') === 'visitor' && visitors.list.length) {
    const v = visitors.list[Math.floor(visitors.list.length / 2)].mesh.position
    cam.tx = cam.fx = v.x; cam.tz = cam.fz = v.z
    cam.dist = Number(PARAMS.get('dist') || 8); cam.pitch = 0.32
  }

  if (follow.target) follow.update(dt)
  else updateCamera(dt)
  marker.update(now)
  UI.refreshDashboard(now)
  const wetHabitat = recentRain(state.day)
  if (now >= nextHabitatReview) {
    nextHabitatReview = now + 350
    let anchors = new Set()
    for (const id of state.unlockedZones) {
      const anchor = grove.trees.find(t => t.zoneId === id && t.risk && !t.dead) || grove.trees.find(t => t.zoneId === id && t.stage >= 1 && !t.dead)
      if (anchor) anchors.add(anchor)
    }
    for (const rec of grove.trees) {
      if (rec.dead) continue // snags keep their leafless dead habit
      const issue = getHealth(state,rec.zoneId).issue
      const condition = anchors.has(rec) ? issue === 'storm' ? 'storm' : issue === 'fire' ? 'charred' : issue === 'insects' ? 'insects' : weather.snow>.65 ? 'snow' : '' : ''
      grove.setCondition(rec,condition)
      grove.setStressTint(rec,issue)
    }
    for (const rec of nurseryGrove.trees) {
      const n = state.nursery.find(n => n.slot===rec.nurserySlot)
      if(n) nurseryGrove.setStressTint(rec,nurseryIssue(n,k,weather.kind==='rain'))
    }
    habitatView(Object.fromEntries(state.unlockedZones.map(id => [id, habitatStatus(grove.trees,id,state.quietZones[id],wetHabitat)])), weather.kind, groundHeight)
  }
  const focus = follow.target ? follow.target.mesh.position : { x:cam.fx, z:cam.fz }
  seasonParticles(k, grove.trees, focus.x, focus.z, sdt)
  ecology.update({
    ...seasonalHabitat(grove.trees,k,state.day,weather),
    [SQUIRREL]: squirrelHabitat(grove.trees,k,state.quietZones,weather.kind),
    [BUTTERFLY]: butterflyHabitat(grove.trees, k, weather.kind),
    [CROW]: crowHabitat(grove.trees, state.unlockedZones, state.quietZones, weather.kind, wetHabitat),
  }, sdt)
  weatherView(weather, dt, focus.x, focus.z, groundHeight(focus.x, focus.z))
  UI.updateHUD(grove, visitors.list.length, weather)
  // The gate is a cutaway while its geometry would cover the visitor camera.
  world.entranceCover.visible = !follow.target || Math.hypot(focus.x - ENTRANCE.x, focus.z - ENTRANCE.z) > 10
  const clippedVisitors = []
  if (follow.target && follow.mode === 'first') {
    for (const v of visitors.list) {
      const {x, z} = v.mesh.position
      const dx = x - camera.position.x, dz = z - camera.position.z
      // Do not draw a head intersecting the lens in the tightly spaced entry line.
      if (v.mesh.visible && (v === follow.target || dx*dx + dz*dz < 2.56)) {
        v.mesh.visible = false
        clippedVisitors.push(v.mesh)
      }
    }
  }
  try { renderer.render(scene, camera) }
  finally { for (const mesh of clippedVisitors) mesh.visible = true }

  if (STATS) {
    const el = document.getElementById('err')
    el.style.display = 'block'
    el.style.top = 'auto'; el.style.bottom = '150px'
    const ri = renderer.info.render
    el.textContent = `calls ${ri.calls} | tris ${ri.triangles} | trees ${grove.trees.length} | visitors ${visitors.list.length}`
  }
}

boot().catch((e) => {
  const el = document.getElementById('err')
  el.style.display = 'block'
  el.textContent += 'boot: ' + (e.stack || e.message) + '\n'
})

if (TEST) window.__game = { state }
