export function shift(day: string, n: number) {
  const t = Date.parse(day)
  return new Date(t + n * 86400000).toISOString().slice(0, 10)
}
export function yesterday(zone: string) {
  return shift(new Date().toLocaleDateString('sv-SE', { timeZone: zone }), -1)
}
