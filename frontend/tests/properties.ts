import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Definition, Picker, ColumnStyle } from '../src/types'
import { resolvedChart, cellStyle, pickerSelection, conversions } from '../src/utils/chart.ts'
import { signature } from '../src/editor/model.ts'

test('common changes keep individual overrides, zero padding and query identity', () => {
  const chart = {
    preset: 'base',
    style: { padding: 0, titleSize: 0, valueSize: 22 },
    type: 'scorecard',
  } as Definition
  for (const titleSize of [16, 18]) {
    const next = resolvedChart(chart, { base: { titleSize, valueSize: 40, padding: 10 } })
    assert.deepEqual(next.style, { titleSize, valueSize: 22, padding: 0 })
    assert.equal(signature(next), signature(chart))
  }
  assert.equal(chart.style.titleSize, 0)
})
test('first matching rule wins, zero and missing values differ', () => {
  const col: ColumnStyle = {
    wrap: true,
    align: 'center',
    rules: [
      { operator: 'lte', value: '0', color: 'red' },
      { operator: 'lt', value: '5', color: 'yellow' },
    ],
  }
  assert.equal(cellStyle(col, null).background, undefined)
  assert.equal(cellStyle(col, 0).background, 'red')
  assert.equal(cellStyle(col, 2).background, 'yellow')
  assert.equal(cellStyle(col, 6).whiteSpace, 'pre-wrap')
  assert.equal(cellStyle(col, 6).textAlign, 'center')
})
test('picker defaults, URL selection and single dates', () => {
  const p = {
    single: true,
    options: [
      { label: 'A', value: 0 },
      { label: 'B', value: 2 },
    ],
  } as Picker
  const range = { start: '2026-01-01', end: '2026-02-01' }
  assert.equal(pickerSelection(p, range, 7).batch, 0)
  assert.equal(pickerSelection(p, range, 2).batch, 2)
  assert.equal(pickerSelection(p, range).dateRange.end, range.start)
})
test('compatible switches retain fields and refresh query keys', () => {
  const a = {
    type: 'table',
    rows: ['day', 'code'],
    metrics: ['total'],
    columnStyles: { code: { wrap: true } },
  } as Definition
  const options = conversions(a, a.rows)
  assert.equal(options.bar, undefined)
  for (const type of ['pivot', 'line']) {
    const b = { ...a, ...options[type], type }
    assert.notEqual(signature(a), signature(b))
    const back = { ...b, ...conversions(b, a.rows).table }
    assert.deepEqual(back.rows, a.rows)
    assert.deepEqual(back.metrics, a.metrics)
    assert.deepEqual(back.columnStyles, a.columnStyles)
  }
})
