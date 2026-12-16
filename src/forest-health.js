import { weatherAt } from './weather.js'

export const stressNames = { drought:'가뭄', insects:'벌레 피해', storm:'폭풍 피해', fire:'화재 흔적' }
export const stressHints = { drought:'물과 그늘을 보강하면 회복합니다.', insects:'수종을 섞어 심고 피해를 살피세요.', storm:'산책로를 정리하면 회복이 빨라집니다.', fire:'복원 작업을 하면 회복이 빨라집니다.' }
const clamp = n => Math.max(0, Math.min(100,n))
export const getHealth = (state,id) => state.forestHealth?.[id] || { score: 100, issue: null, careDay: -1 }
export function tickForestHealth(state, trees, day) {
  const d = Math.floor(day)
  if (state.lastEcologyDay === d) return
  state.lastEcologyDay = d
  const season = Math.floor(d/10)%4, weather = weatherAt(d).kind
  for (const id of state.unlockedZones) {
    const stand = trees.filter(t => t.zoneId === id)
    if (!stand.length) continue
    const h = state.forestHealth[id] = {...getHealth(state,id)}
    h.score = clamp(h.score + (weather === 'rain' ? 10 : 5))
    if (h.score >= 93) h.issue = null
    const diversity=new Set(stand.map(t=>t.spec.id)).size
    let issue = null
    if (d >= 15 && season === 1 && weather === 'clear' && weatherAt(d-1).kind === 'clear' && weatherAt(d-2).kind === 'clear' && d % 4 === 3) issue='drought'
    if (d >= 15 && season <= 1 && stand.length >= 3 && diversity === 1 && d % 6 === 4) issue='insects'
    if (d >= 18 && weather === 'rain' && d % 5 === 0) issue='storm'
    if (d >= 50 && season === 1 && weather === 'clear' && d % 19 === 0) issue='fire'
    if (!h.issue && issue) { h.issue=issue; h.score=clamp(h.score - (issue==='fire'?33:24)) }
    if (h.issue==='insects' && diversity>1) { h.score=clamp(h.score+10); if(h.score>=93) h.issue=null }
  }
}
export function careForest(state, id) {
  const h = state.forestHealth?.[id], today = Math.floor(state.day)
  if (!h?.issue || h.careDay === today) return false
  h.score = clamp(h.score + 24); h.careDay = today
  if (h.score>=93) h.issue=null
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
  n.moist = Math.max(0,Math.min(1,n.moist - dt*.55 + (rain ? dt*.38 : 0)))
  return nurseryIssue(n, season, rain)
}
export function nurseryIssue(n, season, rain) {
  if (n.moist < (season===1 && !rain ? .32 : .25)) return 'drought'
  if (n.pest>=.45) return 'insects'
  return null
}
