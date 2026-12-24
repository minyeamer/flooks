import type { ColumnStyle } from '../types'

export function format(
  value: unknown,
  kind = 'number',
  decimals?: number | null,
  style?: ColumnStyle,
  empty = '데이터 없음',
) {
  kind = style?.format || kind
  if (value == null || value === '') return style?.empty ?? empty
  if (kind === 'date' || kind === 'text') return String(value)
  if (['ym', 'ymd', 'weekday', 'md'].includes(kind)) {
    const raw = String(value),
      iso = raw.slice(0, 10)
    const date = new Date(iso + 'T00:00:00Z')
    if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== iso) return raw
    if (kind === 'md') return iso.slice(5).replace('-', '/')
    if (kind === 'ym') return iso.slice(0, 7)
    const label = iso.split('-').join('. ') + '.'
    return kind === 'weekday' ? label + ' (' + '일월화수목금토'[date.getUTCDay()] + ')' : label
  }
  if (!Number.isFinite(Number(value))) return String(value)
  if (Number(value) === 0 && style?.zero != null) return style.zero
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
  if (kind === 'man' || kind === 'eok') {
    n /= kind === 'man' ? 1e4 : 1e8
    unit = kind === 'man' ? '만' : '억'
  }
  if (kind === 'percent' || kind === 'points') {
    n *= 100
    unit = kind === 'points' ? '%p' : '%'
  }
  if (kind === 'currency_krw') unit = '원'
  const digits =
    style?.decimals ??
    decimals ??
    (['percent', 'points', 'man', 'eok', 'compact_ko'].includes(kind) ? 2 : 0)
  const wrap = style?.parentheses && n < 0
  const label =
    (wrap ? -n : n).toLocaleString('ko-KR', {
      useGrouping: !style?.ungrouped,
      maximumFractionDigits: digits,
      minimumFractionDigits:
        style?.decimals != null || kind === 'percent' || kind === 'points' ? digits : 0,
    }) + unit
  return wrap ? '(' + label + ')' : label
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
