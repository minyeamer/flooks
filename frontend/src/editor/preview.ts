import type { Dataset, Definition, Result } from '../types'
import { signature } from './model.ts'

import { readFields } from './gallery.ts'

function fields(c: Definition) {
  const { rows, columns, metrics } = readFields(c)
  return { dimensions: [...rows, ...columns], metrics }
}

export function fieldProblem(c: Definition, d: Dataset) {
  const { dimensions, metrics } = fields(c)
  if (c.type === 'pivot' && !c.columns?.length) return '열에 측정기준을 추가하세요.'
  if (['table', 'pivot'].includes(c.type) && !c.rows?.length)
    return '행에 측정기준을 추가하세요.'
  if (dimensions.some((k) => !d.dimensions[k])) return '측정기준을 선택하세요.'
  if (new Set(dimensions).size !== dimensions.length) return '중복된 측정기준을 변경하세요.'
  if (!metrics.length || metrics.some((k) => !d.metrics[k])) return '측정항목을 선택하세요.'
  return ''
}

// Retain one projection per immutable response while dragging or resizing the canvas.
const projections = new WeakMap<Result, { key: string; result: Result }>()

// Only use raw API rows. Top N and 기타 are computed later by the plot components.
export function reuse(from: Definition, to: Definition, data?: Result): Result | undefined {
  if (!data) return
  if (signature(from) === signature(to)) return data
  if (
    data.error ||
    from.type === 'scorecard' ||
    to.type === 'scorecard' ||
    from.dataset !== to.dataset ||
    JSON.stringify(from.filters) !== JSON.stringify(to.filters) ||
    JSON.stringify(from.timeRange) !== JSON.stringify(to.timeRange)
  )
    return
  const a = fields(from),
    b = fields(to)
  if (
    a.dimensions.length !== b.dimensions.length ||
    !b.dimensions.every((k) => a.dimensions.includes(k))
  )
    return
  const needed = [
    ...(to.tableOptions?.optionalMetrics || []),
    ...b.metrics,
    to.sort?.field,
    to.denominator,
  ].filter(Boolean)
  if (
    needed.some(
      (k) =>
        !a.metrics.includes(k) &&
        !from.tableOptions?.optionalMetrics?.includes(k) &&
        !a.dimensions.includes(k),
    )
  )
    return
  // A pivot needs grouping sets for each level, a table needs a real grand total.
  if (
    to.type === 'pivot' &&
    (from.type !== 'pivot' || JSON.stringify(from.rows) !== JSON.stringify(to.rows))
  )
    return
  if (to.type === 'table' && to.showTotals && from.type !== 'table') return
  if (to.type === from.type) return data
  const key = [from.type, from.rows?.length, to.type, to.rows?.length].join('/')
  const cached = projections.get(data)
  if (cached?.key === key) return cached.result
  const rows = data.rows || []
  const detail =
    from.type === 'pivot' || from.type === 'table'
      ? rows.filter((r) => Number(r._pivot_total) !== 1 && r._depth === from.rows.length)
      : rows
  const result = {
    ...data,
    rows: to.type === 'table' ? detail.map((r) => ({ ...r, _depth: to.rows.length })) : detail,
  }
  projections.set(data, { key, result })
  return result
}

export function previewError(message: string, status?: number) {
  if (
    status === 401 ||
    status === 403 ||
    /access denied|permission|forbidden|권한/i.test(message)
  )
    return '조회 권한이 없습니다. 로그인과 데이터셋 권한을 확인하세요.'
  if (/bytes billed|maximum bytes|bytes limit|비용 상한|과금 상한/i.test(message))
    return '조회 비용 상한을 초과했습니다. 기간이나 필터로 범위를 좁혀 주세요.'
  if (/missing (rows|metrics)|unknown (dimension|metric)/i.test(message))
    return '누락된 필드를 확인하세요. ' + message
  return message || '차트를 조회할 수 없습니다.'
}
