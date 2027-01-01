import test from 'node:test'
import assert from 'node:assert/strict'
import { linkedParams, linkedHref } from '../src/utils/reportBindings.ts'

const bindings = [
  { label: '기간', targets: { a: 'period', b: 'period' } },
  { label: '매장', targets: { a: 'filter:shop', b: 'filter:report' } },
]
const sel = {
  dateRange: { start: '2026-12-12', end: '2026-12-18' },
  batch: 3,
  filters: { shop: ['A&B', '서울'], local: ['private'] },
}
test('report links map only shared fields and preserve multiselect and reserved names', () => {
  const params = linkedParams(bindings, 'a', 'b', sel)
  const url = new URL(linkedHref('sales', 'b', params), 'https://example.test')
  assert.deepEqual(
    [...url.searchParams],
    [
      ['dashboard', 'b'],
      ['report', 'sales'],
      ['start', '2026-12-12'],
      ['end', '2026-12-18'],
      ['filter.report', 'A&B'],
      ['filter.report', '서울'],
    ],
  )
  assert.equal(linkedParams(bindings, 'a', 'c', sel).size, 0)
  assert.equal(linkedParams(bindings, 'c', 'b', sel).size, 0)
  assert.equal(linkedParams([], 'a', 'b', sel).size, 0)
})
test('cleared report filter overrides target default without carrying local settings', () => {
  assert.deepEqual(
    linkedParams(bindings, 'b', 'a', { ...sel, filters: { report: [] } }).getAll('shop'),
    [''],
  )
})
