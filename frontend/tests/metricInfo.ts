import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applied, metricsFor } from '../src/utils/metricInfo.ts'

test('chart types expose their underlying metrics without duplicate denominators', () => {
  const base = { metric: 'roi', y: 'price', metrics: ['fee', 'total'] } as any
  for (const [type, expected] of Object.entries({
    scorecard: ['roi'],
    line: ['price'],
    bar: ['fee', 'total'],
    table: ['fee', 'total'],
    pivot: ['fee', 'total'],
  }))
    assert.deepEqual(metricsFor({ ...base, type }), expected)
  assert.deepEqual(metricsFor({ ...base, type: 'bar', denominator: 'total' }), base.metrics)
  assert.deepEqual(metricsFor({ ...base, type: 'bar', denominator: 'sales' }), [
    ...base.metrics,
    'sales',
  ])
})
test('only scoped filters, actual periods and merged cross selections are shown', () => {
  const config: any = {
    dashboard: {
      filters: [
        { id: 'one', field: 'shop', operator: 'in', scope: ['x'] },
        { id: 'two', scope: ['y'] },
      ],
    },
    charts: { x: { filters: [{ field: 'kind', operator: 'eq', value: ['A'] }] } },
  }
  const job: any = {
    chart: 'x',
    choice: { mode: 'previous' },
    selection: {
      dateRange: { start: '2026-01-01', end: '2026-01-03' },
      filters: { one: ['mall'], two: ['other'] },
      cross: [{ fields: { brand: ['A'] } }, { fields: { brand: ['A', 'B'] } }],
    },
  }
  const info = applied(config, job)
  assert.deepEqual(
    info.conditions.map((c) => c.value),
    [['mall'], ['A'], ['A', 'B']],
  )
  assert.deepEqual(info.comparison, { start: '2025-12-29', end: '2025-12-31' })
  config.charts.x.timeRange = { mode: 'trailing', days: 14 }
  assert.equal(applied(config, job).start, '2025-12-21')
})
