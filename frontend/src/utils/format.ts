export function format(value: unknown, kind = 'number', decimals?: number | null) {
  if (value == null) return '데이터 없음'
  if (kind === 'date') return String(value)
  let n = Number(value),
    unit = ''
  if (kind === 'compact_ko') {
    for (const [scale, symbol] of [
      [1e12, '조'],
      [1e8, '억'],
      [1e4, '만'],
      [1e3, '천'],
    ] as const) {
      if (Math.abs(n) >= scale) {
        n /= scale
        unit = symbol
        break
      }
    }
  }
  if (kind === 'percent') {
    n *= 100
    unit = '%'
  }
  if (kind === 'currency_krw') unit = '원'
  const digits = decimals ?? (kind === 'percent' || kind === 'compact_ko' ? 2 : 0)
  return (
    n.toLocaleString('ko-KR', {
      maximumFractionDigits: digits,
      minimumFractionDigits: kind === 'percent' ? digits : 0,
    }) + unit
  )
}
export function change(now?: number | null, prev?: number | null, mode = '') {
  if (now == null || prev == null) return '데이터 없음'
  if (!prev) return '해당 사항 없음'
  const ratio = mode === 'points' ? now - prev : (now - prev) / prev
  return (
    (ratio > 0 ? '▲ ' : ratio < 0 ? '▼ ' : '') +
    format(ratio, 'percent', mode === 'points' ? 2 : 1) +
    (mode === 'points' ? 'p' : '')
  )
}
