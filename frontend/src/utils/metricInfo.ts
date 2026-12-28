import type { Config, Definition } from '../types'
import type { Job } from '../components/usePanelData'
import { compareRange, shift } from './date.ts'

export function metricsFor(c: Definition) {
  const ids = c.type === 'scorecard' ? [c.metric] : c.type === 'line' ? [c.y] : c.metrics || []
  return [...new Set([...ids, c.denominator].filter(Boolean))]
}

export function applied(config: Config, job: Job) {
  const c = config.charts[job.chart]
  const { filters, cross, dateRange, batch } = job.selection
  const conditions = config.dashboard.filters
    .filter((f) => filters[f.id]?.length && (!f.scope?.length || f.scope.includes(job.chart)))
    .map((f) => ({
      field: f.field,
      operator: f.operator,
      value: filters[f.id],
      source: '대시보드',
    }))
  for (const f of c.filters || []) conditions.push({ ...f, source: '차트' })
  const values = new Map<string, Set<string>>()
  for (const pick of cross) {
    for (const [field, list] of Object.entries(pick.fields)) {
      const set = values.get(field) ?? new Set<string>()
      list.forEach((v) => set.add(v))
      values.set(field, set)
    }
  }
  for (const [field, list] of values)
    conditions.push({ field, operator: 'in', value: [...list], source: '교차 필터' })
  return {
    conditions,
    batch,
    start:
      c.timeRange?.mode === 'trailing'
        ? shift(dateRange.end, 1 - c.timeRange.days)
        : dateRange.start,
    end: dateRange.end,
    comparison: job.choice && compareRange(dateRange, job.choice),
  }
}
