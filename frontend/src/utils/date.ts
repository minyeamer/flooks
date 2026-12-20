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

export const comparisons = {
  previous: '직전 기간',
  week: '전주',
  month: '전월',
  year: '전년',
  custom: '직접 지정',
}

export type Comparison = { mode: keyof typeof comparisons; custom?: string }

function validDay(day: string) {
  return (
    /^[0-9]{4}-\d\d-\d\d$/.test(day) &&
    day >= '0001-01-01' &&
    Number.isFinite(Date.parse(day)) &&
    shift(day, 0) === day
  )
}

export function compareRange(
  { start, end }: { start: string; end: string },
  choice: Comparison,
) {
  if (!validDay(start) || !validDay(end)) return
  const span = (Date.parse(end) - Date.parse(start)) / 86400000
  if (span < 0 || span >= 90) return
  let from: string
  const { mode, custom } = choice
  if (mode === 'custom') {
    if (!custom || !validDay(custom) || custom >= start) return
    from = custom
  } else if (mode === 'week' || mode === 'previous') {
    from = shift(start, mode === 'week' ? -7 : -span - 1)
  } else {
    // 월말과 윤일은 대상 월의 마지막 날짜로 제한한다.
    const t = new Date(start)
    const day = t.getUTCDate()
    t.setUTCMonth(t.getUTCMonth() - (mode === 'month' ? 1 : 12), 1)
    const first = t.toISOString().slice(0, 10)
    t.setUTCMonth(t.getUTCMonth() + 1, 0)
    from = shift(first, Math.min(day, t.getUTCDate()) - 1)
  }
  if (!validDay(from)) return
  return { start: from, end: shift(from, span) }
}

export function initialComparison(
  p: URLSearchParams,
  range: { start: string; end: string },
): Comparison {
  const mode = p.get('_compare')
  if (mode && Object.hasOwn(comparisons, mode)) {
    const choice = { mode: mode as Comparison['mode'], custom: p.get('_from') || undefined }
    if (compareRange(range, choice)) return choice
  }
  return { mode: 'previous' }
}

import type { NamedRange, Selection, Config, Placement } from '../types'

export type Dates = Selection['dateRange']
export type Override = Dates | NonNullable<NamedRange['preset']>
export type Overrides = Record<string, Override>
export function validRange({ start, end }: Dates) {
  return (
    validDay(start) &&
    validDay(end) &&
    end >= start &&
    Date.parse(end) - Date.parse(start) < 90 * 86400000
  )
}
export function defaultRange(r: NamedRange | undefined, zone: string) {
  const end = yesterday(zone)
  return {
    start: shift(
      end,
      r?.default === 'last_7_days' ? -6 : r?.default === 'last_30_days' ? -29 : 0,
    ),
    end,
  }
}
export function readOverrides(list: NamedRange[], p: URLSearchParams) {
  const result: Overrides = Object.create(null)
  for (const { id } of list) {
    const v = p.get('range.' + id)
    if (!v) continue
    const [start, end] = v.split(',')
    if (validRange({ start, end })) result[id] = { start, end }
    else if (v === 'previous_period' || v === 'week' || v === 'month' || v === 'year')
      result[id] = v
  }
  return result
}
export function resolveRanges(
  list: NamedRange[],
  primary: Dates,
  overrides: Overrides,
  zone: string,
  root = 'primary',
) {
  const resolved: Record<string, Dates> = Object.create(null)
  if (!list.find((r) => r.id === root)?.relativeTo) resolved[root] = primary
  const visiting = new Set<string>()
  function resolve(id: string): Dates {
    if (resolved[id]) return resolved[id]
    const def = list.find((r) => r.id === id)
    if (!def || visiting.has(id)) throw Error('Invalid period reference')
    visiting.add(id)
    const v = Object.hasOwn(overrides, id) ? overrides[id] : undefined
    const preset = v ?? def.preset
    let value: Dates | undefined
    if (typeof preset === 'object') value = preset
    else if (preset)
      value = compareRange(resolve(def.relativeTo || root), {
        mode: preset === 'previous_period' ? 'previous' : preset,
      })
    else value = defaultRange(def, zone)
    if (!value || !validRange(value)) throw Error('Invalid period')
    visiting.delete(id)
    return (resolved[id] = value)
  }
  for (const r of list) resolve(r.id)
  return resolved
}
export function scopedSelection(
  d: Config['dashboard'],
  datasets: Config['datasets'],
  sel: Selection,
  dates: Record<string, Dates>,
  id = d.datePicker?.rangeId || 'primary',
) {
  const filters = { ...sel.filters }
  for (const f of d.filters || [])
    if (
      f.field === datasets[f.dataset]?.dateField &&
      (f.rangeId || d.datePicker?.rangeId || 'primary') !== id
    )
      filters[f.id] = []
  return { ...sel, filters, dateRange: dates[id] ?? sel.dateRange }
}
// 명시적 ID를 우선하고 ID가 없는 중복 배치에는 문서 순서로 고유 키를 부여한다.
export function panelKeys(panels: Placement[]) {
  const used = new Set(panels.map((p) => p.id).filter(Boolean))
  return panels.map((p, i) => {
    if (p.id) return p.id
    const key = used.has(p.chart) ? p.chart + ':' + i : p.chart
    used.add(key)
    return key
  })
}
