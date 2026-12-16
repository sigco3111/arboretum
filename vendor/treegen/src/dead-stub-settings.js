export const deadStubDefaults = Object.freeze({
  amount: 0.5,
  low: 0,
  high: 1,
  scale: 0.5,
})
export const deadStubLimits = {
  amount: [0, 1],
  low: [0, 1],
  high: [0, 1],
  scale: [0.25, 3],
}
export function deadStubSettings(input) {
  if (input !== true && (!input || typeof input !== 'object' || Array.isArray(input)))
    throw TypeError('Invalid dead stub settings')
  const settings = { ...deadStubDefaults }
  for (const [k, v] of Object.entries(input === true ? {} : input)) {
    if (Object.hasOwn(deadStubLimits, k) && Number.isFinite(v)) {
      const [min, max] = deadStubLimits[k]
      settings[k] = Math.max(min, Math.min(max, v))
    } else throw RangeError('Invalid dead stub ' + k)
  }
  if (settings.low > settings.high) {
    const swap = settings.low
    settings.low = settings.high
    settings.high = swap
  }
  return settings
}
