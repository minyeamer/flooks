import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Dataset, Definition } from '../src/types'
import { propose, buildChart } from '../src/editor/gallery.ts'
import { fieldProblem, previewError, reuse } from '../src/editor/preview.ts'

const line = {
  id: 'trend_brand',
  dataset: 'sales',
  type: 'line',
  title: '최근 2주',
  x: 'order_date',
  series: 'brand',
  y: 'payment_amount',
  topN: 1,
  other: true,
  filters: [{ field: 'shop', operator: 'in', value: ['A'] }],
  timeRange: { mode: 'trailing', days: 14 },
  columnStyles: { payment_amount: { decimals: 0 } },
} as Definition
const table = buildChart(propose('table',line),line.dataset,line.id,line)
const data = {
  rows: [
    { order_date: '2026-12-01', brand: 'A', payment_amount: 500 },
    { order_date: '2026-12-01', brand: 'B', payment_amount: 300 },
    { order_date: '2026-12-02', brand: 'A', payment_amount: null },
  ],
}

test('line to table retains every date and brand before Top N and 기타 rendering', () => {
  assert.deepEqual(table.rows, ['order_date', 'brand'])
  assert.deepEqual(table.metrics, ['payment_amount'])
  for (const k of ['title', 'dataset', 'filters', 'timeRange', 'columnStyles'] as const)
    assert.deepEqual(table[k], line[k])
  for (const k of ['topN', 'other', 'series', 'x', 'y'] as const) assert.equal(table[k], undefined)
  const expected = data.rows.map((row) => ({ ...row, _depth: 2 }))
  assert.deepEqual(reuse(line, table, data)?.rows, expected)
  assert.equal('_depth' in data.rows[0], false)
  assert.equal(reuse(line, { ...table, showTotals: true }, data), undefined)
  assert.deepEqual(propose('table',{ ...line, series: '' }).rows, ['order_date'])
})

test('reuse never invents subtotal, ratio or distinct values or crosses filters', () => {
  const pivot = { ...table, type: 'pivot', rows: ['order_date'], columns: ['brand'] }
  for (const change of [
    pivot,
    { filters: [] },
    { dataset: 'elsewhere' },
    { timeRange: { mode: 'trailing', days: 7 } },
    { rows: ['brand'] },
    { metrics: ['roi'] },
    { sort: { field: 'orders', direction: 'asc' } },
  ])
    assert.equal(reuse(line, { ...table, ...change }, data), undefined)
  const raw = {
    rows: [
      { _depth: 0, roi: 0.4 },
      { _depth: 1, roi: 0.8 },
      { _depth: 2, roi: 0.5 },
    ],
  }
  const ratio = { ...table, metrics: ['roi'] }
  assert.deepEqual(reuse(ratio, { ...line, y: 'roi' }, raw)?.rows, [raw.rows[2]])
  assert.deepEqual(
    reuse({ ...pivot, metrics: ['roi'] }, ratio, { rows: raw.rows.slice(0, 2) })?.rows,
    [{ _depth: 2, roi: 0.8 }],
  )
  assert.equal(reuse(line, { ...line, title: '수정', topN: 5 }, data), data)
})

test('preview distinguishes empty, invalid, permission and spend errors', () => {
  assert.deepEqual(reuse(line, table, { rows: [] })?.rows, [])
  assert.match(fieldProblem({ ...table, rows: [] }, {} as Dataset), /행/)
  assert.match(previewError('', 403), /권한/)
  assert.match(previewError('Query exceeded limit for bytes billed'), /비용/)
  assert.match(previewError('unknown dimension'), /필드/)
})
