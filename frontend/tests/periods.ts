import test from 'node:test'
import assert from 'node:assert/strict'
import { panelKeys, resolveRanges, readOverrides, scopedSelection } from '../src/utils/date.ts'
import { joinRows, differences } from '../src/utils/periodComparison.ts'
import type { Config, NamedRange, Placement } from '../src/types'

test('연결 기간은 월말과 윤일을 보정하고 직접 지정한 기간은 URL에서 복원한다', () => {
  const list: NamedRange[] = [
    { id: 'b', label: 'B', relativeTo: 'primary', preset: 'month' },
    { id: 'c', label: 'C', relativeTo: 'b', preset: 'previous_period' },
  ]
  const a = { start: '2024-03-31', end: '2024-04-01' }
  const r = resolveRanges(list, a, {}, 'UTC')
  assert.deepEqual(r.b, { start: '2024-02-29', end: '2024-03-01' })
  assert.deepEqual(r.c, { start: '2024-02-27', end: '2024-02-28' })
  const next = resolveRanges(
    list,
    a,
    readOverrides(list, new URLSearchParams('range.b=2025-01-01,2025-01-01')),
    'UTC',
  )
  assert.deepEqual(next.primary, a)
  assert.equal(next.c.start, '2024-12-31')
  assert.throws(() => resolveRanges([{ ...list[0], relativeTo: 'c' }, list[1]], a, {}, 'UTC'))
})
test('차트를 재사용한 배치와 기간별 날짜 필터를 분리한다', () => {
  const keys = panelKeys([
    { chart: 't' },
    { chart: 't' },
    { chart: 't', id: 't' },
  ] as Placement[])
  assert.equal(new Set(keys).size, 3)
  const config = {
    dashboard: {
      filters: [
        { id: 'a', field: 'day', dataset: 'd' },
        { id: 'b', field: 'day', rangeId: 'b', dataset: 'd' },
      ],
    },
    datasets: { d: { dateField: 'day' } },
  } as unknown as Config
  const dateRange = { start: '2024-03-01', end: '2024-03-01' }
  const filters = { a: ['2024-02-29'], b: ['2024-03-01'], common: ['x'] }
  assert.deepEqual(
    scopedSelection(
      config.dashboard,
      config.datasets,
      { dateRange, filters },
      { b: dateRange },
      'b',
    ).filters,
    { ...filters, a: [] },
  )
  assert.ok(filters.a.length)
})
test('차원 합집합과 총합을 구분하고 0 및 결측과 퍼센트포인트를 처리한다', () => {
  const rows = joinRows(
    ['k'],
    [
      { _depth: 0, n: 6 },
      { k: 'x', n: 1 },
      { k: 'y', n: 5 },
    ],
    [
      { k: 'x', n: 2 },
      { k: 'z', n: 4 },
    ],
    'n',
    0,
  )
  assert.equal(rows.length, 3)
  assert.equal(rows[0].left?.k, 'y')
  assert.equal(rows[1].right?.k, 'z')
  assert.deepEqual(differences(1, null), {})
  assert.deepEqual(differences(1, 0), { delta: 1, rate: undefined })
  assert.equal(differences(0, 1).rate, -1)
  assert.equal(differences(0.25, 0, true).delta, 0.25)
})
