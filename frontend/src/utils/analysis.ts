import type { Config, Definition, Row, Selection } from '../types'
import type { Comparison, Overrides, Dates } from './date'
import type { Frame } from './brush'

export type Sorts = Record<string, Definition['sort']>
export type ViewState = {
  sel: Selection
  overrides: Overrides
  choice: Comparison
  sorts: Sorts
  frame: Frame
}
export type SavedView = ViewState & {
  id: string
  name: string
  relative: boolean
  schema: string
}

// 필터나 패널의 의미가 달라졌다면 이전 선택을 다른 필드로 전달하지 않는다.
export function viewSchema({ dashboard: d, charts }: Config) {
  return JSON.stringify([
    d.datePicker.rangeId,
    d.datePicker.parameter,
    d.datePicker.single,
    d.datePicker.options,
    d.dateRanges?.map((r) => [r.id, r.relativeTo, r.preset, r.default]),
    d.filters.map((f) => [f.id, f.dataset, f.field, f.operator, f.scope, f.rangeId]),
    d.panels.map((p) => {
      const c = charts[p.chart]
      return [
        p.id,
        p.chart,
        p.rangeId,
        p.compareTo,
        c.dataset,
        c.rows,
        c.columns,
        c.x,
        c.series,
        c.metrics,
      ]
    }),
  ])
}
// A dashboard may already use "report" as a filter ID.
export function filterParam(id: string) {
  return ['report', 'dashboard', 'start', 'end', '_compare', '_from'].includes(id) ? 'filter.' + id : id
}

export function dashboardLink(id: string, view?: string, report?: string) {
  const params = new URLSearchParams({ dashboard: id })
  if (report) params.set('report', report)
  if (view) params.set('view.local', view)
  return '?' + params
}

export function rolling(range: Dates, end: string) {
  const span = Date.parse(range.end) - Date.parse(range.start)
  return { start: new Date(Date.parse(end) - span).toISOString().slice(0, 10), end }
}
export function restorePeriod(view: SavedView, end: string) {
  // 독립 기간 사이의 간격도 보존해 두 기간이 같은 날짜로 겹치지 않게 한다.
  const offset = Date.parse(end) - Date.parse(view.sel.dateRange.end)
  const rebase = (r: Dates) =>
    view.relative
      ? rolling(r, new Date(Date.parse(r.end) + offset).toISOString().slice(0, 10))
      : r
  const overrides: Overrides = Object.fromEntries(
    Object.entries(view.overrides).map(([id, value]) => [
      id,
      typeof value === 'string' ? value : rebase(value),
    ]),
  )
  return { sel: { ...view.sel, dateRange: rebase(view.sel.dateRange) }, overrides }
}
export function dependsOn(id: string, target: string, defs: Config['dashboard']['dateRanges']) {
  const seen = new Set<string>()
  while (id && !seen.has(id)) {
    if (id === target) return true
    seen.add(id)
    id = defs?.find((r) => r.id === id)?.relativeTo || ''
  }
  return false
}
export function impact(
  d: Config['dashboard'],
  datasets: Config['datasets'],
  panel: Config['dashboard']['panels'][number],
  filter?: { field?: string; scope?: string[]; rangeId?: string; dataset?: string },
  period?: string,
) {
  const root = d.datePicker?.rangeId || 'primary'
  const ids = [panel.rangeId || root, ...(panel.compareTo ? [panel.compareTo] : [])]
  if (filter?.scope?.length && !filter.scope.includes(panel.chart))
    return { applies: false, reason: '적용 범위 밖' }
  const active = ids.filter((id) =>
    period
      ? dependsOn(id, period, d.dateRanges)
      : !filter?.field ||
        filter.field !== datasets[filter.dataset || '']?.dateField ||
        id === (filter.rangeId || root),
  )
  return { applies: !!active.length, reason: active.length ? active.join(' · ') : '다른 기간' }
}

// 한쪽에 없는 항목만 0으로 간주하고, 값이 누락된 행은 잔여 금액으로 분리한다.
export function contribution(
  pairs: { left?: Row; right?: Row }[],
  metric: string,
  a: Row | undefined,
  b: Row | undefined,
  limit = 5,
  focus?: Row,
) {
  const amount = (row?: Row) => (row ? (row[metric] == null ? NaN : Number(row[metric])) : 0)
  // GROUPING SETS can return a NULL grand total for an empty period.
  function periodTotal(row: Row | undefined, side: 'left' | 'right') {
    if (row?.[metric] != null) return amount(row)
    return pairs.some((p) => p[side]) ? NaN : 0
  }
  const current = periodTotal(a, 'left')
  const previous = periodTotal(b, 'right')
  const total = current - previous
  if (!Number.isFinite(total)) return
  const rows = pairs.map(({ left, right }) => ({
    row: (left ?? right)!,
    current: amount(left),
    previous: amount(right),
    state: !right ? '신규' : !left ? '이탈' : '',
    delta: amount(left) - amount(right),
  }))
  const valid = rows.filter((r) => Number.isFinite(r.delta))
  const up = valid
    .filter((r) => r.delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, limit)
  const down = valid
    .filter((r) => r.delta < 0)
    .sort((a, b) => a.delta - b.delta)
    .slice(0, limit)
  const zero = valid.filter((r) => r.state && r.delta === 0).slice(0, limit)
  const entries = [...up, ...down, ...zero]
  const selected = valid.find((r) => r.row === focus)
  if (selected && !entries.includes(selected)) entries.unshift(selected)
  const remaining = rows.length - entries.length
  const restCurrent = current - entries.reduce((sum, item) => sum + item.current, 0)
  const restPrevious = previous - entries.reduce((sum, item) => sum + item.previous, 0)
  const rest = total - entries.reduce((sum, item) => sum + item.delta, 0)
  const unmatched =
    valid.length !== rows.length ||
    (['current', 'previous'] as const).some((side) => {
      const expected = side === 'current' ? current : previous
      return Math.abs(expected - valid.reduce((sum, item) => sum + item[side], 0)) > 1e-6
    })
  return {
    total,
    current,
    previous,
    rows: valid,
    up,
    down,
    rest,
    entries,
    selected,
    remaining,
    unmatched,
    remainder: { current: restCurrent, previous: restPrevious, delta: rest },
    expandable:
      valid.length > entries.length &&
      valid.some((r) => (r.delta !== 0 || r.state) && !entries.includes(r)),
  }
}
