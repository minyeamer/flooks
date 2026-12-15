import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Config, Selection } from '../src/types'
import { groups, linkedFilter, applySelection } from '../src/utils/explore.ts'

const config = {
  datasets: { ds: { dateField: 'day' } },
  charts: {
    a: { id: 'a', dataset: 'ds', type: 'line', series: 'brand', x: 'day' },
    b: { id: 'b', dataset: 'ds', type: 'pivot', rows: ['brand', 'item'], columns: ['shop'] },
    c: { id: 'c', dataset: 'other', type: 'bar', x: 'other' },
  },
  dashboard: {
    filters: [
      { id: 'brand', field: 'brand', operator: 'in', scope: ['a'] },
      { id: 'item', field: 'item', operator: 'eq', scope: ['b'] },
      { id: 'shop', field: 'shop', operator: 'in', scope: ['b'], independent: true },
      { id: 'date', field: 'day', operator: 'in' },
    ],
  },
} as unknown as Config
const sel: Selection = {
  dateRange: { start: '2025-01-01', end: '2025-01-02' },
  filters: { item: ['i'], shop: ['s'] },
}
const step = { field: 'brand', value: 'sample' }
test('drill dimensions stay in dataset and exclude ancestors', () => {
  assert.deepEqual(groups(config, config.charts.a, [step]), ['day', 'item', 'shop'])
})
test('cross filter respects scope, date range and independent controls', () => {
  assert.equal(linkedFilter(config, config.charts.a, step, sel)?.id, 'brand')
  assert.equal(linkedFilter(config, config.charts.b, step, sel), undefined)
  assert.equal(
    linkedFilter(config, config.charts.a, { field: 'day', value: '2024-12-30' }, sel),
    undefined,
  )
  assert.deepEqual(applySelection(config, sel, 'brand', ['sample']).filters, {
    brand: ['sample'],
    item: [],
    shop: ['s'],
  })
  assert.deepEqual(sel.filters.item, ['i'])
})
