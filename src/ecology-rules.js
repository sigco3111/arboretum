// The pilot deliberately uses one flowering species and one zone.
export const PILOT_ZONE = 'A'
export const BUTTERFLY = 'butterfly'
export const isCherryBloomSeason = (season) => season === 0
export const isPilotBloom = (tree, season) => !tree.dead && isCherryBloomSeason(season) && tree.spec.id === 'cherry' && tree.stage >= 1 && tree.zoneId === PILOT_ZONE
export const butterflyHabitat = (trees, season, weather) => weather === 'clear' ? trees.find(t => isPilotBloom(t, season)) : undefined

export const CROW = 'crow'
export function habitatStatus(trees, zoneId, quiet, recentRain) {
  const grove = trees.filter(t => t.zoneId === zoneId)
  const mature = grove.filter(t => !t.dead && t.stage === 2)
  const snags = grove.filter(t => t.dead && t.keptHabitat)
  const shelter = [...snags, ...mature]
  const diversity = new Set(grove.filter(t => !t.dead).map(t => t.spec.id)).size
  const moisture = Math.min(100, Math.round(20 + Math.min(24, shelter.length * 7) + Math.min(20, diversity * 5) + (zoneId === 'B' ? 16 : 0) + (recentRain ? 28 : 0)))
  return { mature, snags, shelter, diversity, moisture, quiet: Boolean(quiet) }
}
export function crowHabitat(trees, zoneIds, quietZones, weather, recentRain) {
  if (weather !== 'clear') return undefined
  for (const id of zoneIds) {
    const h = habitatStatus(trees, id, quietZones[id], recentRain)
    if (h.quiet && (new Set(h.mature.map(t => t.spec.id)).size >= 2 || (h.mature.length && h.snags.length))) return h.shelter[0]
  }
}
export const wildlifeName = { [BUTTERFLY]: '나비', [CROW]: '까마귀' }

export const RABBIT = 'rabbit'
export const EAGLE = 'eagle'
wildlifeName[RABBIT] = '토끼'
wildlifeName[EAGLE] = '독수리'
export function seasonalHabitat(trees, season, day, weather) {
  const matureTree = trees.find(t => t.zoneId && t.stage >= 1 && !t.dead)
  const dayOfSeason = Math.floor(day) % 10
  return {
    [RABBIT]: season === 3 && weather.snow >= .45 ? matureTree : undefined,
    [EAGLE]: season === 2 && dayOfSeason >= 3 && dayOfSeason <= 8 && weather.kind === 'clear' ? matureTree : undefined,
  }
}

export const SQUIRREL = 'squirrel'
wildlifeName[SQUIRREL] = '다람쥐'
export function squirrelHabitat(trees, season, quietZones, weather) {
  if ((season !== 1 && season !== 2) || weather !== 'clear') return undefined
  return trees.find(t => !t.dead && quietZones[t.zoneId] && t.stage >= 1 && ['oak','pine'].includes(t.spec.id) && trees.some(o=>o!==t && !o.dead && o.zoneId===t.zoneId && o.stage>=1))
}
