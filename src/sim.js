import { NURSERY_STAGE_DAYS, selectNurserySeed, zonePull } from './park-plan.js'
import { careForest, getHealth, nurseryStress, tickForestHealth, updateNurseryStress } from './forest-health.js'
import { weatherAt, weatherAttendance } from './weather.js'
// Game state, time, seasons, nursery, economy, visitors, automation, save.
import { SPECIES, STAGE_DAYS } from './trees.js'
import { ZONES } from './world.js'

export const DAY_SECONDS = 60 // 1 game day at x1
export const SEASON_DAYS = 10
export const ORDER_WINDOW_DAYS = 11
export const SEASONS = ['봄', '여름', '가을', '겨울']

export const GRADES = ['일반', '우수', '최고급']
export const GRADE_MULT = [1, 1.8, 3.2]

export const state = {
  money: 5000,
  day: 0, // fractional game days
  speed: 1,
  reputation: 0,
  unlockedZones: ['A'],
  unlockedSpecies: ['oak', 'birch', 'pine'],
  discovered: [], // species ever grown to 묘목
  nursery: [], // {slot, spec, grade, growth (0..2 fractional), moist 0..1}
  buildings: { shop: false, cafe: false },
  donationBoxes: { A: false, B: false, C: false },
  satAvg: null, // rolling visitor satisfaction 0..100
  admission: 1000,
  premiumTicket: 2000, // zone C extra
  auto: { on: false, water: true, plant: true, sell: true },
  totalVisitors: 0,
  attendance: [], // recent game days: arrivals, gate revenue and visits by area
  attendanceStart: 0,
  totalEarned: 0,
  stats: { sold: 0, planted: 0, ordersDone: 0 },
  orders: [], // {id, specId, grade, qty, daysLeft, reward}
  quietZones: {},
  forestHealth: {},
  lastEcologyDay: -1,
  wildlife: [], // observations with species, zone and in-game day
  compRewards: [], // claimed 도감 milestone ids
  visitors: [],
  nextOrderId: 1,
}

export const spec = (id) => SPECIES.find((s) => s.id === id)

export function recordWildlife(id, zoneId) {
  if (state.wildlife.some(item => item.id === id)) return false
  state.wildlife.push({ id, zoneId, day: Math.floor(state.day) })
  return true
}

export function discover(id) {
  if (!state.discovered.includes(id)) state.discovered.push(id)
}

// ---------- compendium collection rewards ----------
export const COMP_REWARDS = [
  { n: 3, money: 1500, rep: 0, label: '3종 수집' },
  { n: 5, money: 3000, rep: 3, label: '5종 수집' },
  { n: 7, money: 6000, rep: 5, label: '7종 수집' },
  { n: 10, money: 15000, rep: 10, label: '전 종 수집', title: '수목원장' },
]
// grants any unclaimed milestones at/below the discovered count; returns granted
export function checkCompRewards() {
  const got = []
  for (const r of COMP_REWARDS) {
    if (state.discovered.length < r.n || state.compRewards.includes(r.n)) continue
    state.compRewards.push(r.n)
    state.money += r.money
    state.reputation = Math.min(100, state.reputation + r.rep)
    got.push(r)
  }
  return got
}
export const zone = (id) => ZONES.find((z) => z.id === id)

export const seasonOf = (day) => Math.floor(day / SEASON_DAYS) % 4
export const seasonBlend = (day) => (day % SEASON_DAYS) / SEASON_DAYS
export const yearOf = (day) => Math.floor(day / (SEASON_DAYS * 4)) + 1
export const dayOfSeason = (day) => Math.floor(day % SEASON_DAYS) + 1

// ---------- nursery ----------
export function plantSeed(slotIdx, specId) {
  const s = spec(specId)
  const seedCost = Math.round(s.cost * 0.35)
  if (state.money < seedCost) return null
  if (state.nursery.some((n) => n.slot === slotIdx)) return null
  state.money -= seedCost
  const n = { slot: slotIdx, spec: s, grade: 0, growth: 0, moist: 0.8 }
  state.nursery.push(n)
  discover(specId)
  return n
}

export const seedlingPrice = (n, viaOrder = false) => Math.round(n.spec.cost * 0.5 * GRADE_MULT[n.grade] * (viaOrder ? 1.25 : 1))
export function sellSeedling(n, viaOrder = false) {
  if (!state.nursery.includes(n) || n.growth < 2) return 0
  const price = seedlingPrice(n, viaOrder)
  state.money += price
  state.totalEarned += price
  state.stats.sold++
  state.nursery.splice(state.nursery.indexOf(n), 1)
  return price
}

export function takeSeedling(n) {
  // remove from nursery without pay (transplant to arboretum)
  const i = state.nursery.indexOf(n)
  if (i !== -1) state.nursery.splice(i, 1)
}

// grade rises at growth milestones if moisture was kept up
function tickNursery(dtDays, events) {
  const setting = nurseryStress(state, state.nursery)
  for (const n of [...state.nursery]) {
    const stress = updateNurseryStress(n, dtDays, setting)
    const wasStage = Math.floor(n.growth)
    n.growth = Math.min(2, n.growth + dtDays / NURSERY_STAGE_DAYS * (stress ? 0.55 : 1))
    const nowStage = Math.floor(n.growth)
    if (nowStage > wasStage && n.grade < 2 && !stress) {
      n.grade++
      events.push({ type: 'grade', n })
    }
    if (n.growth >= 2 && !n.readyNotified) {
      n.readyNotified = true
      events.push({ type: 'ready', n })
    }
  }
}

// ---------- orders ----------
export function newOrder(day) {
  const pool = SPECIES.filter((s) => state.unlockedSpecies.includes(s.id))
  const s = pool[Math.floor(Math.random() * pool.length)]
  const grade = Math.min(2, Math.floor(day / 30) + (Math.random() < 0.35 ? 1 : 0))
  const qty = 1 + Math.floor(Math.random() * 2)
  const reward = Math.round(s.cost * 0.5 * GRADE_MULT[grade] * qty * 0.25)
  return { id: state.nextOrderId++, specId: s.id, grade, qty, daysLeft: ORDER_WINDOW_DAYS, reward }
}

function tickOrders(dtDays, events) {
  for (const o of [...state.orders]) {
    o.daysLeft -= dtDays
    if (o.daysLeft <= 0) {
      state.orders.splice(state.orders.indexOf(o), 1)
      events.push({ type: 'expired', o })
    }
  }
}

export const orderStock = (o) => state.nursery.filter(n => n.growth >= 2 && n.spec.id === o.specId && n.grade >= o.grade).sort((a,b) => a.grade-b.grade)
export const orderPayout = (o, stock = orderStock(o)) => o.reward + stock.slice(0,o.qty).reduce((sum,n)=>sum+seedlingPrice(n,true),0)
export function fulfillOrder(o) {
  if (!state.orders.includes(o) || o.daysLeft <= 0) return 0
  const matches = orderStock(o)
  if (matches.length < o.qty) return 0
  let total = o.reward
  for (let i = 0; i < o.qty; i++) total += sellSeedling(matches[i], true)
  state.money += o.reward
  state.totalEarned += o.reward
  state.stats.ordersDone++
  state.reputation = Math.min(100, state.reputation + 2)
  state.orders.splice(state.orders.indexOf(o), 1)
  return total
}

// ---------- visitors ----------
// appeal per zone: sum of tree appeal weighted by maturity
export function zoneAppeal(zoneId, trees) {
  let a = 0
  for (const t of trees) if (t.zoneId === zoneId && !t.dead) a += t.spec.appeal * (t.stage + 1) * (.55 + .45*getHealth(state,zoneId).score/100)
  return a
}

function publicPlantings(trees) {
  return trees.filter(t => !t.dead && state.unlockedZones.includes(t.zoneId) && !state.quietZones[t.zoneId])
}
const ticketDemand = () => Math.exp(-(state.admission - 1000) / (state.admission > 1000 ? 1600 : 3500))
export function visitorCapacity(trees, weather = weatherAt(state.day).kind) {
  const view = publicPlantings(trees)
  const diversity = new Set(view.map(t => t.spec.id)).size
  const pull = state.unlockedZones.filter(id=>!state.quietZones[id]).reduce((total,id)=>total+(zonePull(view,id,seasonOf(state.day))-1),0)
  const appeal = (1.6 + diversity * 1.05 + pull * 1.9 + (diversity ? state.reputation * .045 : 0))
    * (state.buildings.shop ? 1.12 : 1) * (state.buildings.cafe ? 1.16 : 1)
  return Math.min(14, Math.max(1, Math.floor(appeal * ticketDemand() * weatherAttendance(weather))))
}
// Keep a small trail-only income to recover from low funds; public planting
// improves both arrival pace and how many people can be in the park at once.
export function visitorInterval(cap, weather, roll = Math.random()) {
  return (18 + roll * 8) / (Math.min(2.0, 1 + (cap - 1) * .13) * weatherAttendance(weather) * Math.min(1.3, ticketDemand()))
}
// A premium detour is optional, and an empty scenic area should not
// earn a premium. Already unlocked zones retain their planting access.
export function premiumReady(trees) {
  return trees.filter(t=>t.zoneId==='C' && !t.dead && !t.risk).length >= 2
}
export function premiumDemand(trees) {
  if (!premiumReady(trees)) return 0
  return .8 * Math.exp(-state.premiumTicket / 2700)
}
export function collectAdmission(price) {
  noteAttendance('arrivals', 1)
  noteAttendance('gate', price)
  state.money += price
  state.totalEarned += price
}

export function noteAttendance(key, value) {
  const day = Math.floor(state.day)
  let row = state.attendance.find(r=>r.day===day)
  if (!row) {
    row={day, arrivals:0, gate:0, zones:{}}
    state.attendance.push(row)
    state.attendance = state.attendance.filter(r=>r.day>=day-6)
  }
  if (key==='zone') row.zones[value]=(row.zones[value] || 0)+1
  else if (key==='arrivals' || key==='gate') row[key]+=value
}
export function attendanceWeek() {
  const current=Math.floor(state.day)
  const first = Math.max(current-6, Math.min(current,state.attendanceStart))
  return Array.from({length:current-first+1},(_,i)=>{
    const day=first+i
    return state.attendance.find(r=>r.day===day) || {day, arrivals:0, gate:0, zones:{}}
  })
}

// per-visitor visit result: spend + satisfaction (satisfaction feeds reputation)
export function visitorVisit(trees, visitedZoneIds, weather = weatherAt(state.day).kind, premiumPrice = state.premiumTicket) {
  const div = new Set(trees.filter((t) => !t.dead).map((t) => t.spec.id)).size
  let sat = 50 + Math.min(30, visitedZoneIds.reduce((s, id) => s + zoneAppeal(id, trees), 0) * 0.8)
  sat += Math.min(10, div * 1.2)
  sat -= Math.max(0, (state.admission - 800) / 4000) * 35
  if (state.buildings.shop) sat += 4
  if (state.buildings.cafe) sat += 6
  sat = Math.max(0, Math.min(100, sat + (Math.random() * 14 - 7)))

  let spend = 0
  for (const id of visitedZoneIds) {
    if (zone(id).premium) spend += premiumPrice
    if (state.donationBoxes[id] && sat > 55)
      spend += Math.round(Math.min(1200, 120 + zoneAppeal(id, trees) * 8) * (0.6 + Math.random() * 0.8))
  }
  // gift shop: souvenirs scale with collection diversity; cafe spend scales with satisfaction
  if (state.buildings.shop && Math.random() < 0.25 + sat / 200) spend += 400 + div * 60
  const rainy = weather === 'rain'
  if (state.buildings.cafe && Math.random() < (rainy ? 0.54 : 0.3) + sat / 200)
    spend += Math.round((900 + sat * 5) * (rainy ? 1.16 : 1))
  return { spend, sat, gate: visitedZoneIds.filter(id=>zone(id).premium).length*premiumPrice }
}

// ---------- main tick (dtDays fractional game days) ----------
export function tick(dtDays, trees) {
  const events = []
  state.day += dtDays
  tickForestHealth(state,trees,state.day,events)
  tickNursery(dtDays, events)
  tickOrders(dtDays, events)
  // order board refills slowly
  if (state.orders.length < 2 && Math.random() < dtDays * 0.32) {
    const o = newOrder(state.day)
    state.orders.push(o)
    events.push({ type: 'order', o })
  }
  // reputation drift toward diversity-based baseline
  const div = new Set(trees.filter((t) => !t.dead).map((t) => t.spec.id)).size
  const baseline = Math.min(60, div * 5 + Math.floor(trees.filter((t) => !t.dead && t.stage === 2).length / 3))
  state.reputation += (baseline - state.reputation) * Math.min(1, dtDays * 0.05)
  // growth stages for planted trees are handled by grove caller (needs recs)
  return events
}

// ---------- bulk / watering helpers ----------
export const restoreForest = (id, trees) => careForest(state,id,trees)
export function waterSeedling(n) { n.moist = 1 }
export function waterAll() {
  let c = 0
  for (const n of state.nursery) if (n.moist < 0.95) { n.moist = 1; c++ }
  return c
}
// fill every free bed with one species; returns planted count
export function plantAllBeds(specId, bedCount) {
  let c = 0
  for (let i = 0; i < bedCount; i++) {
    if (state.nursery.some((n) => n.slot === i)) continue
    if (!plantSeed(i, specId)) break
    c++
  }
  return c
}
// sell ready seedlings no pending order needs; returns {count, total}
export function sellReady() {
  let count = 0, total = 0
  for (const n of [...state.nursery]) {
    if (n.growth < 2) continue
    if (state.orders.some((o) => o.specId === n.spec.id && o.grade <= n.grade)) continue
    total += sellSeedling(n)
    count++
  }
  return { count, total }
}

// ---------- automation (위임) ----------
let nextAutoPlantDay = -1
export function resetAutoPlantClock() { nextAutoPlantDay = -1 }
export function autoTick(currentPlan, nurseryBeds) {
  if (!state.auto?.on) return []
  const did = []
  // water dry seedlings
  if (state.auto.water) for (const n of state.nursery) if (n.moist < 0.3) n.moist = 1
  // Reassess every two simulated seconds, not on every rendered frame.
  if (state.auto.plant && state.money >= 1000 && state.nursery.length < nurseryBeds.length && state.day >= nextAutoPlantDay) {
    nextAutoPlantDay = state.day + 2 / DAY_SECONDS
    const pick = selectNurserySeed({ plan: currentPlan(), orders: state.orders, nursery: state.nursery,
      unlocked: SPECIES.filter(s => state.unlockedSpecies.includes(s.id)), money: state.money - 650, season: seasonOf(state.day) })
    if (pick) {
      const slot = nurseryBeds.findIndex((_, i) => !state.nursery.some(n => n.slot === i))
      if (slot >= 0 && plantSeed(slot, pick.spec.id))
        did.push(`${pick.spec.ko} 씨앗 심기 · ${pick.zone ? pick.zone.ko + '에 필요' : pick.reason}`)
    }
  }
  // sell 최고급 overflow when beds full and no matching order
  const full = state.nursery.length >= nurseryBeds.length
  if (state.auto.sell && full) {
    const plan = currentPlan()
    const sellable = state.nursery.find(
      (n) => n.growth >= 2 && n.grade === 2 && !plan.some(p => p.site && p.suggested === n.spec.id) && !state.orders.some((o) => o.specId === n.spec.id && o.grade <= n.grade),
    )
    if (sellable) {
      const p = sellSeedling(sellable)
      did.push(`${sellable.spec.ko} 최고급 묘목 판매 +${p.toLocaleString()}원`)
    }
  }
  return did
}

// ---------- save ----------
export const SAVE_KEY = 'arboretum-save-v1'
export function snapshot(grove) {
  const data = {
    ...state,
    trees: grove.trees.map((t) => ({
      spec: t.spec.id, stage: t.stage, x: t.x, z: t.z, zoneId: t.zoneId, plantedDay: t.plantedDay,
      vitality: t.vitality ?? 100, risk: !!t.risk, careDay: t.careDay ?? -1,
      dead: !!t.dead, deadDay: t.deadDay ?? 0, keptHabitat: !!t.keptHabitat,
    })),
    nursery: state.nursery.map((n) => ({ slot: n.slot, spec: n.spec.id, grade: n.grade, growth: n.growth, moist: n.moist, pest: n.pest || 0 })),
  }
  delete data.visitors
  return data
}
export function applySave(data) {
  resetAutoPlantClock()
  const { trees, nursery, ...rest } = data
  for (const key of Object.keys(state)) {
    if (key !== 'visitors' && Object.hasOwn(rest, key)) state[key] = rest[key]
  }
  state.attendance = Array.isArray(rest.attendance) ? rest.attendance : []
  state.attendanceStart = Number.isInteger(rest.attendanceStart) ? rest.attendanceStart : state.attendance[0]?.day ?? Math.floor(state.day)
  if (!Array.isArray(state.wildlife)) state.wildlife = []
  if (!state.forestHealth || typeof state.forestHealth !== 'object') state.forestHealth = {}
  if (!state.quietZones || typeof state.quietZones !== 'object') state.quietZones = {}
  if (typeof state.auto !== 'object' || state.auto === null)
    state.auto = { on: Boolean(state.auto), water: true, plant: true, sell: true }
  else state.auto = { on: false, water: true, plant: true, sell: true, ...state.auto }
  return { trees: trees || [], nursery: nursery || [] }
}
