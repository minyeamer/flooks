import type { Config, Selection } from '../types'
import type { Cross } from './cross'

export type Interval = { source: string; start: string; end: string }
export type Frame = { cross: Cross[]; interval?: Interval }

export function axisSlice(labels: string[], a: number, b: number) {
  return labels.slice(Math.min(a, b), Math.max(a, b) + 1)
}

export function nearest(positions: number[], x: number) {
  let best = 0
  for (let i = 1; i < positions.length; i++)
    if (Math.abs(x - positions[i]) < Math.abs(x - positions[best])) best = i
  return best
}

export function follows(config: Config, id: string, interval?: Interval) {
  return !!interval && id !== interval.source && !config.charts[id].timeRange?.mode
}

// 수동 선택을 변경하지 않고 조회 기간과 충돌하는 날짜 조건만 일시 중지한다.
export function windowSelection(config: Config, sel: Selection, frame: Frame) {
  const { interval, cross } = frame
  const dateRange = interval ? { start: interval.start, end: interval.end } : sel.dateRange
  const outside = (days?: string[]) =>
    days?.some((day) => day < dateRange.start || day > dateRange.end)
  const filters = { ...sel.filters }
  const paused: string[] = []
  for (const f of config.dashboard.filters) {
    const ds = config.datasets[f.dataset]
    if (f.field === ds.dateField && outside(filters[f.id])) {
      filters[f.id] = []
      paused.push(ds.dimensions[f.field].label)
    }
  }
  const active = cross.filter((p) => {
    const ds = config.datasets[config.charts[p.source].dataset]
    if (!outside(p.fields[ds.dateField])) return true
    paused.push(config.charts[p.source].title || p.source)
    return false
  })
  return { request: { ...sel, dateRange, filters, cross: active }, paused }
}
