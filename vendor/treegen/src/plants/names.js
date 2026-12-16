// Local display names share the original recipe, seed and thumbnail. Only
// exact aliases resolve as recipe keys. Catalogue search also folds accents.
export const regionalNames = new Map([
  ['Ghaf Tree', { alias: 'Khejri', region: 'kutch' }],
  ['Patagonian Cypress', { alias: 'Alerce', region: 'chile' }],
  ['Winter’s Bark', { alias: 'Canelo', region: 'chile' }],
  ['Chilean Hazelnut', { alias: 'Avellano chileno', region: 'chile' }],
])

const canonical = new Map([...regionalNames].map(([name, { alias }]) => [alias, name]))
canonical.set('Coigue', 'Coigüe')
export const resolveSpecies = (name) => canonical.get(name) ?? name
