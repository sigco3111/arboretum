import { SAVE_KEY, ORDER_WINDOW_DAYS, snapshot, spec } from './sim.js'
import { ZONES } from './world.js'

const format = 'arboretum-save'
const version = 1
export const MAX_SAVE_BYTES = 2 * 1024 * 1024
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const bool = v => typeof v === 'boolean'
const number = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isFinite(v) && v >= min && v <= max
const int = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= min && v <= max
const species = v => typeof v === 'string' && !!spec(v)
const zone = v => ZONES.some(z => z.id === v)
const zones = (v, check) => object(v) && Object.entries(v).every(([k, value]) => zone(k) && check(value))
const listed = (v, check, limit) => Array.isArray(v) && v.length <= limit && v.every(x => check(x))
const pos = (v, limit) => object(v) && number(v.x, -limit, limit) && number(v.z, -limit, limit)
const shape = (v, rules) => object(v) && Object.entries(rules).every(([k, check]) => Object.hasOwn(v, k) && check(v[k]))

// Validate user-selected files before offering to replace the current save.
export function parseSaveFile(text, bedCount, radius) {
  const file = JSON.parse(text)
  if (!object(file) || file.format !== format || file.version !== version) throw new Error('format')
  const data = file.data
  const limit = radius * 1.2
  const building = v => bool(v) || pos(v, limit)
  const valid = shape(data, {
    money: number, day: number, speed: v => [0, 1, 3].includes(v), reputation: v => number(v, 0, 100),
    unlockedZones: v => listed(v, zone, ZONES.length) && v.includes('A') && new Set(v).size === v.length,
    unlockedSpecies: v => listed(v, species, 64) && v.length > 0 && new Set(v).size === v.length,
    discovered: v => listed(v, species, 64),
    stats: v => shape(v, { sold: int, planted: int, ordersDone: int }),
    buildings: v => shape(v, { shop: building, cafe: building }),
    donationBoxes: v => zones(v, bool), quietZones: v => zones(v, bool),
    satAvg: v => v === null || number(v, 0, 100),
    admission: v => int(v, 0, 5000), premiumTicket: v => int(v, 0, 8000),
    auto: v => shape(v, { on: bool, water: bool, plant: bool, sell: bool }),
    totalVisitors: int, totalEarned: int, nextOrderId: v => int(v, 1),
    lastEcologyDay: v => int(v, -1), attendanceStart: int,
    attendance: v => listed(v, a => shape(a, { day: int, arrivals: int, gate: int, zones: x => zones(x, int) }), 7),
    forestHealth: v => zones(v, h => shape(h, { score: x => number(x, 0, 100),
      issue: x => [null, 'drought', 'insects', 'storm', 'fire'].includes(x), careDay: x => int(x, -1) })),
    wildlife: v => listed(v, o => shape(o, { id: x => ['butterfly', 'crow', 'rabbit', 'eagle', 'squirrel'].includes(x), zoneId: zone, day: int }), 5),
    compRewards: v => listed(v, x => [3, 5, 7, 10].includes(x), 4),
    orders: v => listed(v, o => shape(o, { id: x => int(x, 1), specId: species, grade: x => int(x, 0, 2),
      qty: x => int(x, 1, 2), daysLeft: x => number(x, 0, ORDER_WINDOW_DAYS), reward: int }), 2),
    nursery: v => listed(v, n => shape(n, { slot: x => int(x, 0, bedCount - 1), spec: species, grade: x => int(x, 0, 2),
      growth: x => number(x, 0, 2), moist: x => number(x, 0, 1), pest: x => number(x, 0, 1) }), bedCount)
      && new Set(v.map(n => n.slot)).size === v.length,
    trees: v => listed(v, t => pos(t, limit) && shape(t, { spec: species, stage: x => int(x, 0, 2),
      zoneId: zone, plantedDay: x => number(x, -1000) })
      && (!Object.hasOwn(t, 'vitality') || number(t.vitality, 0, 100))
      && (!Object.hasOwn(t, 'risk') || bool(t.risk))
      && (!Object.hasOwn(t, 'careDay') || int(t.careDay, -1))
      && (!Object.hasOwn(t, 'dead') || bool(t.dead))
      && (!Object.hasOwn(t, 'deadDay') || int(t.deadDay))
      && (!Object.hasOwn(t, 'keptHabitat') || bool(t.keptHabitat)), 10000),
  })
  if (!valid) throw new Error('data')
  // Copy only known keys, including in sections used in HTML or world lookups.
  const { buildings, auto, stats, trees, nursery, orders, wildlife, forestHealth, attendance } = data
  const pick = (v, keys) => Object.fromEntries(keys.split(' ').filter(k => Object.hasOwn(v, k)).map(k => [k, v[k]]))
  const rows = (v, keys) => v.map(x => pick(x, keys))
  return {
    ...Object.fromEntries(Object.keys(data).filter(k => [
      'money', 'day', 'speed', 'reputation', 'unlockedZones', 'unlockedSpecies', 'discovered', 'donationBoxes',
      'quietZones', 'satAvg', 'admission', 'premiumTicket', 'totalVisitors', 'totalEarned', 'nextOrderId',
      'lastEcologyDay', 'attendanceStart', 'compRewards',
    ].includes(k)).map(k => [k, data[k]])),
    buildings: Object.fromEntries(['shop', 'cafe'].map(k => [k, bool(buildings[k]) ? buildings[k] : pick(buildings[k], 'x z')])),
    auto: pick(auto, 'on water plant sell'), stats: pick(stats, 'sold planted ordersDone'),
    trees: rows(trees, 'spec stage x z zoneId plantedDay vitality risk careDay dead deadDay keptHabitat'), nursery: rows(nursery, 'slot spec grade growth moist pest'),
    orders: rows(orders, 'id specId grade qty daysLeft reward'), wildlife: rows(wildlife, 'id zoneId day'),
    forestHealth: Object.fromEntries(Object.entries(forestHealth).map(([id, h]) => [id, pick(h, 'score issue careDay')])),
    attendance: rows(attendance, 'day arrivals gate zones'),
  }
}

export function downloadSave(grove) {
  const now = new Date()
  const stamp = now.toISOString().slice(0, 19).replace(/:/g, '-')
  const url = URL.createObjectURL(new Blob([JSON.stringify({ format, version, data: snapshot(grove) }, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `arboretum-save-${stamp}.json`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// Track the last value read or written by this tab so a second tab cannot
// silently overwrite a newer run, especially just after importing or resetting.
export function createSaveStore(onStatus) {
  let lastRaw = null, blocked = false, navigating = false
  function read() {
    try {
      lastRaw = localStorage.getItem(SAVE_KEY)
      if (lastRaw === null) return null
      const data = JSON.parse(lastRaw)
      if (!object(data) || !Array.isArray(data.trees) || !Array.isArray(data.nursery)) throw new Error('data')
      return data
    } catch {
      blocked = lastRaw !== null
      onStatus(blocked ? 'invalid' : 'error')
      return null
    }
  }
  function write(raw) {
    try {
      if (localStorage.getItem(SAVE_KEY) !== lastRaw) {
        onStatus('conflict')
        return false
      }
      if (raw === null) localStorage.removeItem(SAVE_KEY)
      else if (raw !== lastRaw) localStorage.setItem(SAVE_KEY, raw)
      lastRaw = raw
      return true
    } catch {
      onStatus('error')
      return false
    }
  }
  return {
    read,
    save(grove) {
      if (blocked || navigating) return
      if (write(JSON.stringify(snapshot(grove)))) onStatus('saved')
    },
    replace(data) {
      if (!write(data === null ? null : JSON.stringify(data))) return false
      navigating = true
      location.reload()
      return true
    },
  }
}
