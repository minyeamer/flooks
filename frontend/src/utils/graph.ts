import type { Dataset, Definition, Row } from '../types'
import { format } from './format.ts'

export const graphs = {
  grouped: '세로 그룹 막대',
  stacked: '세로 누적 막대',
  percent: '세로 100% 누적 막대',
  horizontal: '가로 그룹 막대',
  horizontalStacked: '가로 누적 막대',
  horizontalPercent: '가로 100% 누적 막대',
  trend: '다중 지표 시계열',
  combo: '복합 차트',
  pie: '원형',
  donut: '도넛',
  area: '영역 그래프',
}
export type Graph = keyof typeof graphs
export const circular = (g?: Graph) => g === 'pie' || g === 'donut'
export const normalized = (g?: Graph) => g === 'percent' || g === 'horizontalPercent'
export function graphProblem(g: Graph | undefined, metrics: string[], x: string, d: Dataset) {
  if (circular(g) && metrics.length !== 1) return '원형과 도넛은 지표를 한 개만 선택하세요.'
  if (g === 'combo' && metrics.length !== 2)
    return '막대와 선에 사용할 지표를 순서대로 두 개 선택하세요.'
  if (g === 'trend' && d.dimensions[x]?.type !== 'date' && x !== d.dateField)
    return '시계열의 가로축에는 날짜 필드를 선택하세요.'
  return ''
}
export function numberValue(v: Row[string]) {
  return v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)
}

export function graphData(c: Definition, d: Dataset, rows: Row[]) {
  const g = c.graph
  const pie = circular(g),
    horizontal = !!g?.startsWith('horizontal')
  const pct = normalized(g) || !!c.denominator
  const key = c.sort?.field || c.metrics[0]
  const temporal =
    g === 'trend' ||
    (g === 'combo' && (d.dimensions[c.x]?.type === 'date' || c.x === d.dateField))
  const data = rows
    .slice()
    .sort((a, b) => {
      const left = numberValue(a[key]),
        right = numberValue(b[key])
      if (left === null || right === null) return Number(left === null) - Number(right === null)
      return (right - left) * (c.sort?.direction === 'asc' ? -1 : 1)
    })
    .slice(0, c.topN || undefined)
  if (temporal) data.sort((a, b) => String(a[c.x]).localeCompare(String(b[c.x])))
  let warning = ''
  const raw = c.metrics.map((k) => data.map((r) => numberValue(r[k])))
  const totals = data.map((r, i) =>
    c.denominator
      ? numberValue(r[c.denominator])
      : raw.reduce((sum, v) => sum + (v[i] ?? 0), 0),
  )
  const diff = totals.map((total, i) =>
    total === null ? null : total - raw.reduce((sum, v) => sum + (v[i] ?? 0), 0),
  )
  const fields = c.metrics.slice()
  if (pct && c.denominator && diff.some((n) => n !== null && Math.abs(n) > 0.001)) {
    fields.push('_residual')
    raw.push(diff)
  }
  if (pct || pie) {
    if (raw.some((v) => v.includes(null)) || totals.includes(null))
      warning = '누락된 값이 있어 구성비를 계산할 수 없습니다.'
    else if (pie ? data.length && raw[0].every((v) => v === 0) : totals.includes(0))
      warning = '분모가 0인 구성비는 표시할 수 없습니다.'
    else if (totals.some((n) => n !== null && n < 0))
      warning = '분모가 음수인 구성비는 표시할 수 없습니다.'
    else if (raw.some((v) => v.some((n) => n !== null && n < 0)))
      warning = '음수 또는 음수 차액이 있어 구성비를 표시할 수 없습니다.'
  }
  const values = raw.map((v) =>
    v.map((n, i) => (!pct ? n : n === null || !totals[i] ? null : n / totals[i]!)),
  )
  function display(n: unknown, k: string, axis = false) {
    const metric = d.metrics[k],
      style = c.columnStyles?.[k]
    const kind = pct ? 'percent' : style?.format || metric?.format || 'number'
    const unit = pct ? '' : metric?.unit || ''
    const percent = kind === 'percent' || kind === 'points' || (!style?.format && unit === '%')
    if (n === '-' || (typeof n === 'number' && Number.isNaN(n))) return '데이터 없음'
    const label = format(
      n,
      percent ? (kind === 'points' ? 'points' : 'percent') : axis ? 'compact_ko' : kind,
      axis ? 1 : c.decimals,
      pct ? undefined : { ...style, format: undefined },
    )
    if (n == null || n === '' || percent || (!axis && kind === 'currency_krw')) return label
    return label + (kind === 'currency_krw' ? '원' : unit)
  }
  // Time series with mixed rates and amounts need separate scales.
  const rate = fields.map((k) => {
    const fmt = c.columnStyles?.[k]?.format || d.metrics[k]?.format
    return fmt === 'percent' || fmt === 'points' || d.metrics[k]?.unit === '%'
  })
  const second = g === 'combo' ? 1 : g === 'trend' ? rate.findIndex((v) => v !== rate[0]) : -1
  const axes = fields.map((_, i) =>
    g === 'combo' ? i : second > 0 && rate[i] !== rate[0] ? 1 : 0,
  )
  return { data, fields, values, warning, display, horizontal, pie, pct, axes, second }
}
