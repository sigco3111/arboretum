// The pilot deliberately uses one flowering species and one zone.
export const PILOT_ZONE = 'A'
export const BUTTERFLY = 'butterfly'
export const isCherryBloomSeason = (season) => season === 0
export const isPilotBloom = (tree, season) => isCherryBloomSeason(season) && tree.spec.id === 'cherry' && tree.stage >= 1 && tree.zoneId === PILOT_ZONE
export const butterflyHabitat = (trees, season, weather) => weather === 'clear' ? trees.find(t => isPilotBloom(t, season)) : undefined
