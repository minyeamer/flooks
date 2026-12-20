import test from 'node:test'
import assert from 'node:assert/strict'
import {
  contribution,
  restorePeriod,
  impact,
  dashboardLink,
  viewSchema,
  type SavedView,
} from '../src/utils/analysis.ts'
import { joinRows } from '../src/utils/periodComparison.ts'
import type { Config, Placement } from '../src/types'
test('상대 기간을 다시 계산하고 종속 기간과 고정 날짜를 구분한다', () => {
  const range = { start: '2024-12-29', end: '2025-01-01' }
  const view = {
    sel: { dateRange: range },
    relative: true,
    overrides: { a: range, b: 'week', c: { start: '2024-12-28', end: '2024-12-28' } },
  } as SavedView
  const next = restorePeriod(view, '2024-03-02')
  assert.equal(next.sel.dateRange.start, '2024-02-28')
  assert.deepEqual(next.overrides, {
    a: next.sel.dateRange,
    b: 'week',
    c: { start: '2024-02-27', end: '2024-02-27' },
  })
  assert.deepEqual(
    restorePeriod({ ...view, relative: false }, '2024-03-02').sel.dateRange,
    range,
  )
  assert.equal(dashboardLink('report'), '?dashboard=report')
})
test('차트 위치만 바뀌면 보기를 유지하고 데이터 연결이 달라지면 무효화한다', () => {
  const c = {
    dashboard: { datePicker: {}, filters: [], panels: [{ chart: 'x' }] },
    charts: { x: { dataset: 'one' } },
  } as unknown as Config
  const before = viewSchema(c)
  c.dashboard.panels[0].x = 50
  assert.equal(viewSchema(c), before)
  c.charts.x.dataset = 'two'
  assert.notEqual(viewSchema(c), before)
})
test('한쪽의 신규·이탈 항목과 나머지가 원본 총차액과 일치한다', () => {
  const a = [
    { x: 'new', m: 10 },
    { x: 'up', m: 6 },
    { x: 'flat', m: 0 },
    { _depth: 0, m: 16 },
  ]
  const b = [
    { x: 'old', m: 13 },
    { x: 'up', m: 2 },
    { _depth: 0, m: 15 },
  ]
  const pairs = joinRows(['x'], a, b, 'm', 0)
  const v = contribution(pairs, 'm', a.at(-1), b.at(-1), 1)!
  assert.deepEqual(
    [v.up[0].delta, v.down[0].delta, v.rest, v.total, v.unmatched],
    [10, -13, 4, 1, false],
  )
  assert.equal(contribution(pairs, 'm', { m: 0 }, { m: 0 })!.unmatched, true)
  assert.equal(contribution(pairs, 'm', { m: null }, { m: 1 }), undefined)
})
test('기간의 간접 의존성, 날짜 필터 및 적용 범위를 함께 검사한다', () => {
  const d = {
    datePicker: {},
    dateRanges: [
      { id: 'b', relativeTo: 'primary' },
      { id: 'c', relativeTo: 'b' },
    ],
  } as Config['dashboard']
  const ds = { one: { dateField: 'day' } } as Config['datasets']
  const p = { chart: 'x', rangeId: 'c', compareTo: 'b' } as Placement
  assert.equal(impact(d, ds, p, undefined, 'primary').applies, true)
  assert.equal(impact(d, ds, p, { dataset: 'one', field: 'day' }).applies, false)
  assert.equal(impact(d, ds, p, { dataset: 'one', field: 'day', rangeId: 'b' }).reason, 'b')
  assert.equal(impact(d, ds, p, { scope: ['y'] }).applies, false)
})
