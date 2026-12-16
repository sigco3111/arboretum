// Forecast derived from the in-game calendar so a reload cannot reroll weather.
export function weatherAt(day) {
  const d = Math.max(0, Math.floor(day))
  const forecast = (n) => {
    const season = Math.floor(n / 10) % 4
    const chance = ((Math.imul(n + 39, 0x45d9f3b) ^ Math.imul(n + 91, 0x27d4eb2d)) >>> 0) % 100
    if (season === 3) return chance < 37 ? 'snow' : 'clear'
    return n > 0 && chance < (season === 1 ? 38 : 25) ? 'rain' : 'clear'
  }
  const kind = forecast(d)
  const snow = Math.floor(d / 10) % 4 === 3
    ? Math.max(kind === 'snow' ? 0.8 : 0, forecast(d-1) === 'snow' ? 0.58 : 0, forecast(d-2) === 'snow' ? 0.24 : 0)
    : 0
  return { kind, snow }
}

export const weatherLabel = { clear: '맑음', rain: '비', snow: '눈' }
export const weatherAttendance = (kind) => kind === 'rain' ? 0.74 : kind === 'snow' ? 0.88 : 1

export const recentRain = (day) => weatherAt(day).kind === 'rain' || (day >= 1 && weatherAt(day - 1).kind === 'rain')
