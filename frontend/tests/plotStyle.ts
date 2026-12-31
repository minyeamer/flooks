import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dimensionPalette, legendLayout, targetBounds } from '../src/utils/plotStyle.ts'
import { copyStyle } from '../src/utils/chart.ts'
import type { Definition } from '../src/types'

test('pinned dimension colors survive changed membership, order and chart type', () => {
  const colors = { brand: { A: '#b23456', M: '#345678' } }
  const line = { type: 'line', series: 'brand', seriesColors: { A: '#aa1111' } } as Definition
  const donut = { type: 'bar', x: 'brand', graph: 'donut' } as Definition
  const first = dimensionPalette(line, colors, ['A', 'B', 'M'])
  const second = dimensionPalette(donut, colors, ['M', 'A', 'C'])
  assert.equal(first[0], '#b23456')
  assert.equal(first[0], second[1])
  assert.equal(first[2], second[0])
  assert.equal(dimensionPalette({ ...line, series: 'shop' }, colors, ['A'])[0], '#aa1111')
})

test('style paste preserves target query, title and placement and copies the reference line', () => {
  const a = {
    type: 'line',
    x: 'date',
    y: 'amount',
    series: 'brand',
    inset: 75,
    title: 'source',
    legend: { position: 'right' },
    targetLine: { enabled: true, value: 987 },
  } as Definition
  const b = {
    type: 'line',
    x: 'day',
    y: 'cost',
    series: 'shop',
    title: 'target',
    id: 'chart',
    topN: 4,
    inset: 12,
    dataset: 'sales',
  } as Definition
  const result = copyStyle(a, b)
  for (const k of Object.keys(b)) assert.deepEqual(result[k], b[k])
  assert.deepEqual(result.legend, a.legend)
  assert.deepEqual(result.targetLine, a.targetLine)
})

test('compact charts reserve a separate row for legend and collapse side presets', () => {
  for (const pos of ['left', 'right']) {
    assert.equal(legendLayout(pos, 600, false).offsets[pos], 128)
    assert.equal(legendLayout(pos, 360, false).offsets.top, 36)
    assert.equal(legendLayout(pos, 600, true).legend.orient, 'horizontal')
  }
  assert.equal(legendLayout('hidden', 360, true).legend.show, false)
  assert.equal(legendLayout('bottom', 360, true).offsets.bottom, 36)
  assert.deepEqual(targetBounds(undefined), {})
  assert.equal(targetBounds({ enabled: true, value: 20 }).max({ max: 12 }), 20)
  assert.equal(targetBounds({ enabled: true, value: -20 }).min({ min: 0 }), -20)
})
