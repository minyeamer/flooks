export function shift(day: string, n: number) {
  const t = Date.parse(day)
  return new Date(t + n * 86400000).toISOString().slice(0, 10)
}
export function yesterday(zone: string, now = new Date()) {
  return shift(now.toLocaleDateString('sv-SE', { timeZone: zone }), -1)
}

export function initialRange(params: URLSearchParams, zone: string, now = new Date()) {
  const day = yesterday(zone, now)
  return { start: params.get('start') || day, end: params.get('end') || day }
}
