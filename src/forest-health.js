import { weatherAt } from './weather.js'

export const stressNames = { drought:'가뭄', insects:'벌레 피해', storm:'폭풍 피해', fire:'화재 흔적' }
export const stressHints = { drought:'물과 그늘을 보강하면 회복합니다.', insects:'수종을 섞어 심고 피해를 살피세요.', storm:'산책로를 정리하면 회복이 빨라집니다.', fire:'복원 작업을 하면 회복이 빨라집니다.' }
const clamp = n => Math.max(0, Math.min(100,n))
export const getHealth = (state,id) => state.forestHealth?.[id] || { score: 100, issue: null, careDay: -1 }
export function tickForestHealth(state, trees, day, events) {
  const d = Math.floor(day)
  if (state.lastEcologyDay === d) return
  state.lastEcologyDay = d
  const season = Math.floor(d/10)%4, weather = weatherAt(d).kind
  const stands = state.unlockedZones.map(id => [id, trees.filter(t => t.zoneId === id && !t.dead)])
  const fireZones = stands.filter(([id, stand]) => stand.length >= 2 && (!getHealth(state, id).issue || getHealth(state, id).score + 5 >= 93))
  const fireZone = d >= 50 && season === 1 && weather === 'clear' && d % 19 === 0 && fireZones.length
    ? fireZones[Math.floor(d / 40) % fireZones.length][0] : null
  for (const [id, stand] of stands) {
    if (!stand.length && !state.forestHealth[id]?.issue) continue
    const h = state.forestHealth[id] = {...getHealth(state,id)}
    h.score = clamp(h.score + (weather === 'rain' ? 10 : 5))
    if (h.score >= 93) h.issue = null
    if (!stand.length) continue
    const diversity=new Set(stand.map(t=>t.spec.id)).size
    let issue = null
    if (d >= 15 && season === 1 && weather === 'clear' && weatherAt(d-1).kind === 'clear' && weatherAt(d-2).kind === 'clear' && d % 4 === 3) issue='drought'
    if (d >= 15 && season <= 1 && stand.length >= 3 && diversity === 1 && d % 6 === 4) issue='insects'
    if (d >= 18 && weather === 'rain' && d % 5 === 0) issue='storm'
    if (id === fireZone) issue='fire'
    let injured
    if (!h.issue && issue) {
      h.issue=issue; h.score=clamp(h.score - (issue==='fire'?33:24))
      if (issue === 'fire') {
        // One tree suffers severe damage. The rest recover with the stand.
        injured = stand.find(t => t.risk) || stand[Math.floor(d / 19) % stand.length]
        injured.vitality = Math.max(1, Math.min(48, treeVitality(injured)))
        if (!injured.risk) events?.push({ type: 'risk', rec: injured })
        injured.risk = true
      }
    }
    if (h.issue==='insects' && diversity>1) { h.score=clamp(h.score+10); if(h.score>=93) h.issue=null }
    for (const rec of stand) {
      if (rec === injured) continue // always give a newly injured tree time for care
      if (rec.risk && h.issue === 'fire') {
        rec.vitality = Math.max(0, treeVitality(rec) - 12)
        if (!rec.vitality) {
          rec.dead = true; rec.deadDay = d; rec.risk = false
          events?.push({ type: 'dead', rec })
        }
      } else if (!rec.risk && h.issue) {
        rec.vitality = Math.max(65, treeVitality(rec) - 6)
      } else healTree(rec, 12)
    }
  }
}
export function careForest(state, id, trees) {
  const h = state.forestHealth?.[id], today = Math.floor(state.day)
  if (!h?.issue || h.careDay === today) return false
  h.score = clamp(h.score + 24); h.careDay = today
  if (h.score>=93) h.issue=null
  // zone care also nurses its hurt trees back a little
  if (trees) for (const rec of trees) if (!rec.dead && rec.zoneId === id) healTree(rec, 16)
  return true
}

// ---------- per-tree vitality: severe damage can kill a tree ----------
// Ordinary zone damage heals on its own; a tree only reaches 고사 위험 after
// heavy or repeated hits. Care brings it back before it dies, and a dead tree
// stays standing as a snag (고목) until the keeper clears it.
export const RECOVER_AT = 60
export const treeVitality = (rec) => rec.vitality ?? 100
function healTree(rec, amount) {
  rec.vitality = Math.min(100, treeVitality(rec) + amount)
  if (rec.risk && rec.vitality >= RECOVER_AT) rec.risk = false
}
// one personal tending per tree per day
export function careTree(state, rec) {
  const today = Math.floor(state.day)
  if (!rec || !rec.risk || rec.dead || rec.careDay === today) return false
  rec.careDay = today
  healTree(rec, 50)
  return true
}
export function nurseryStress(state, nursery) {
  const season = Math.floor(state.day/10)%4, rain = weatherAt(state.day).kind === 'rain'
  const counts = new Map()
  for (const n of nursery) counts.set(n.spec.id,(counts.get(n.spec.id)||0)+1)
  return { season, rain, counts }
}
export function updateNurseryStress(n, dt, {season,rain,counts}) {
  const mono = counts.get(n.spec.id)>=3
  n.pest = Math.max(0, Math.min(1,(n.pest||0)+dt*(mono && season<=1 ? .12 : -.28)))
  n.moist = Math.max(0,Math.min(1,n.moist - dt*.24 + (rain ? dt*.16 : 0)))
  return nurseryIssue(n, season, rain)
}
export function nurseryIssue(n, season, rain) {
  if (n.moist < (season===1 && !rain ? .32 : .25)) return 'drought'
  if (n.pest>=.45) return 'insects'
  return null
}
