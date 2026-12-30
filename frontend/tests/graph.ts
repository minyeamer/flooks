import { test } from 'node:test'
import assert from 'node:assert/strict'
import { graphData, graphs, numberValue, type Graph } from '../src/utils/graph.ts'
import { buildChart, check, readFields } from '../src/editor/gallery.ts'
import type { Definition, Dataset } from '../src/types'

const d = {
  dateField: 'day',
  dimensions: { day: { type: 'date' }, shop: { type: 'string' } },
  metrics: { sales: { unit: '원', format: 'number' }, rate: { unit: '%', format: 'percent' } },
} as Dataset
const chart = (graph: Graph) =>
  ({ type: 'bar', graph, x: 'day', metrics: ['sales', 'rate'] }) as Definition
const rows = [
  { day: '2026-01-02', sales: 10000, rate: 0.25 },
  { day: '2026-01-01', sales: 0, rate: null },
]
test('combo and trend use dates in order, preserve missing values and show the units of each axis', () => {
  for (const g of ['combo', 'trend'] as const) {
    const { display, data, values, axes } = graphData(chart(g), d, rows)
    assert.deepEqual(axes, [0, 1])
    assert.deepEqual(
      data.map((r) => r.day),
      ['2026-01-01', '2026-01-02'],
    )
    assert.deepEqual(values, [
      [0, 10000],
      [null, 0.25],
    ])
    assert.equal(display(10000, 'sales', true), '1만원')
    assert.equal(display(10000, 'sales'), '10,000원')
    assert.equal(display(0.25, 'rate'), '25.00%')
    assert.match(display(0.25, 'rate', true), /%$/)
    assert.equal(display(null, 'rate'), '데이터 없음')
  }
  assert.equal(numberValue(''), null)
  assert.equal(numberValue('0'), 0)
})
test('composition, residual and unusable denominators', () => {
  const c = chart('horizontalPercent')
  const row = { sales: 30, rate: 10, base: 50 }
  const sum = graphData(c, d, [row])
  assert.ok(sum.horizontal)
  assert.deepEqual(sum.values, [[0.75], [0.25]])
  assert.equal(sum.display(0.75, 'rate'), '75.00%')
  c.denominator = 'base'
  assert.deepEqual(graphData(c, d, [row]).values, [[0.6], [0.2], [0.2]])
  assert.match(graphData(c, d, [{ ...row, base: 0 }]).warning, /분모가 0/)
  assert.match(graphData(c, d, [{ ...row, sales: -20 }]).warning, /음수/)
  assert.match(graphData(c, d, [{ ...row, base: null }]).warning, /누락/)
  assert.match(
    graphData({ ...chart('donut'), metrics: ['sales'] }, d, [{ sales: 0 }]).warning,
    /분모/,
  )
})
test('graph mapping validation and round trip', () => {
  for (const g of Object.keys(graphs) as Graph[]) {
    const c = chart(g)
    if (g === 'area') {
      c.type = 'line'
      c.y = 'sales'
    }
    if (g === 'pie' || g === 'donut') c.metrics = ['sales']
    const m = readFields(c)
    assert.equal(check(m, d).problem, '')
    assert.equal(buildChart(m, 'sales', 'id', c).graph, g)
  }
  assert.match(check(readFields(chart('pie')), d).problem, /한 개/)
  assert.match(check(readFields({ ...chart('combo'), metrics: ['sales'] }), d).problem, /두 개/)
  assert.match(check(readFields({ ...chart('trend'), x: 'shop' }), d).problem, /날짜/)
})
