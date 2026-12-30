import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Dataset, Definition } from '../src/types'
import { readFields, propose } from '../src/editor/gallery.ts'
import { applyFields, editFields, describe } from '../src/editor/fieldEdit.ts'

const d = {
  dateField: 'day',
  dimensions: { brand: {}, day: { type: 'date' }, shop: {}, region: {} },
  metrics: {
    qty: { aggregation: 'SUM', description: '세트수량' },
    amount: {},
    expiry: { format: 'date' },
  },
} as Dataset
const pivot = {
  type: 'pivot',
  rows: ['brand', 'day'],
  columns: ['region'],
  metrics: ['qty', 'amount'],
  sort: { field: 'qty', direction: 'desc' },
  columnStyles: { qty: { color: 'red' }, amount: { color: 'blue' } },
  heatmap: { qty: 'red' },
} as unknown as Definition
const m = readFields(pivot)
test('insert, move across slots and reorder by original gaps without mutating history', () => {
  const a = editFields(
    m,
    { id: 'brand', slot: 'rows', index: 0 },
    { slot: 'rows', index: 2 },
    d,
  )
  assert.deepEqual(a.rows, ['day', 'brand'])
  const b = editFields(a, { id: 'shop' }, { slot: 'columns', index: 0 }, d)
  assert.deepEqual(b.columns, ['shop', 'region'])
  const c = editFields(
    b,
    { id: 'brand', slot: 'rows', index: 1 },
    { slot: 'columns', index: 1 },
    d,
  )
  assert.deepEqual(c.rows, ['day'])
  assert.deepEqual(c.columns, ['shop', 'brand', 'region'])
  assert.deepEqual(m.rows, ['brand', 'day'])
  assert.deepEqual(m.columns, ['region'])
})
test('metric order preserves sort and styles, removal only clears linked entries', () => {
  const a = editFields(
    m,
    { id: 'amount', slot: 'metrics', index: 1 },
    { slot: 'metrics', index: 0 },
    d,
  )
  const { next, effects } = applyFields(pivot, a)
  assert.deepEqual(next.metrics, ['amount', 'qty'])
  assert.deepEqual(effects, [])
  assert.deepEqual(next.sort, pivot.sort)
  assert.deepEqual(next.columnStyles, pivot.columnStyles)
  const b = editFields(a, { id: 'qty', slot: 'metrics', index: 1 }, { slot: 'remove' }, d)
  const result = applyFields(next, b)
  assert.equal(result.next.sort.field, '')
  assert.deepEqual(result.next.columnStyles, { amount: { color: 'blue' } })
  assert.deepEqual(result.next.heatmap, {})
  assert.equal(result.effects.length, 3)
  assert.equal(pivot.sort.field, 'qty')
  assert.match(describe(d.metrics.qty, true), /SUM.*세트수량/)
})
test('required slots, duplicates, stale positions and incompatible types', () => {
  assert.throws(
    () => editFields(m, { id: 'region', slot: 'columns', index: 0 }, { slot: 'rows' }, d),
    /하나 이상/,
  )
  assert.throws(() => editFields(m, { id: 'brand' }, { slot: 'columns' }, d), /이미/)
  assert.throws(
    () => editFields(m, { id: 'qty', slot: 'metrics', index: 1 }, { slot: 'remove' }, d),
    /변경/,
  )
  assert.throws(() => editFields(m, { id: 'day' }, { slot: 'metrics' }, d), /지표/)
  assert.throws(() => editFields(m, { id: 'qty' }, { slot: 'rows' }, d), /차원/)
  const card = propose('scorecard')
  assert.throws(
    () =>
      editFields(
        card,
        { id: 'amount' },
        { slot: 'metrics' },
        d,
        { filters: [{}] } as Definition,
        { sums: ['qty'] },
      ),
    /사용할 수 없는/,
  )
  const draft = editFields(
    propose('pivot'),
    { id: 'shop' },
    { slot: 'columns' },
    d,
    undefined,
    {},
    true,
  )
  assert.deepEqual(draft.columns, ['shop'])
})
test('swap line axes, remove optional series and reject dates as values', () => {
  const line = {
    type: 'line',
    x: 'day',
    series: 'shop',
    y: 'amount',
    seriesColors: { store: 'red' },
  } as Definition
  const a = readFields(line)
  const swap = editFields(a, { id: 'shop', slot: 'columns', index: 0 }, { slot: 'rows' }, d)
  assert.deepEqual(swap.rows, ['shop'])
  assert.deepEqual(swap.columns, ['day'])
  assert.throws(() => editFields(a, { id: 'expiry' }, { slot: 'metrics' }, d), /사용할 수 없는/)
  const b = editFields(a, { id: 'shop', slot: 'columns', index: 0 }, { slot: 'remove' }, d)
  assert.equal(applyFields(line, b).next.seriesColors, undefined)
})
