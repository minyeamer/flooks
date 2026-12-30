import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Dataset, Definition } from '../src/types'
import type { Draft } from '../src/editor/model'
import {
  buildChart,
  check,
  excluded,
  kinds,
  propose,
  readFields,
  replaceChart,
  type Kind,
} from '../src/editor/gallery.ts'

const d = {
  dateField: 'day',
  dimensions: { day: { label: '주문일자' }, brand: { label: '브랜드' } },
  metrics: {
    amount: { label: '금액', format: 'number' },
    qty: { label: '수량', format: 'number' },
    expiry: { label: '소비기한', format: 'date' },
  },
} as Dataset
const fields = {
  table: { rows: ['day'], metrics: ['amount', 'qty'] },
  pivot: { rows: ['day'], columns: ['brand'], metrics: ['amount', 'qty'] },
  line: { x: 'day', series: 'brand', y: 'amount', topN: 8, other: true },
  bar: { x: 'brand', metrics: ['amount'] },
  scorecard: { metric: 'amount' },
}
const direct: Record<Kind, Kind[]> = {
  table: ['bar'],
  pivot: ['table'],
  line: ['table', 'pivot', 'scorecard'],
  bar: ['table', 'line', 'scorecard'],
  scorecard: [],
}
function example(type: Kind) {
  return {
    id: 'original',
    dataset: 'sales',
    title: '매출',
    type,
    ...fields[type],
  } as Definition
}
for (const source of kinds)
  for (const target of kinds) {
    if (source === target) continue
    test('gallery ' + source + ' → ' + target, () => {
      const c = example(source)
      const plan = propose(target, c)
      const status = check(plan, d, c)
      assert.equal(status.blocked, '')
      assert.equal(!status.problem, direct[source].includes(target))
      if (status.problem) {
        if (plan.rows[0] === '') plan.rows[0] = 'day'
        if (target === 'pivot' && !plan.columns[0])
          plan.columns[0] = plan.rows[0] === 'day' ? 'brand' : 'day'
        if (!plan.metrics[0]) plan.metrics[0] = 'amount'
      }
      assert.equal(check(plan, d, c).problem, '')
      const next = buildChart(plan, c.dataset, c.id, c)
      assert.equal(next.type, target)
      assert.equal(next.title, c.title)
      assert.deepEqual(readFields(next), { ...plan, columns: plan.columns.filter(Boolean) })
      assert.deepEqual(c, example(source))
    })
  }
test('gallery requires an explicit representative metric and pivot dimension', () => {
  const table = example('table')
  assert.deepEqual(propose('scorecard', table).metrics, [''])
  assert.deepEqual(propose('pivot', table).columns, [''])
  const card = buildChart(
    { ...propose('scorecard', table), metrics: ['qty'] },
    'sales',
    'original',
    table,
  )
  assert.deepEqual(excluded(table, card, d), ['주문일자', '금액'])
  const line = example('line')
  assert.deepEqual(propose('pivot', line), {
    type: 'pivot',
    rows: ['day'],
    columns: ['brand'],
    metrics: ['amount'],
  })
})
test('gallery checks supported data types, filters, comparison and duplicates', () => {
  const c = example('line')
  const m = propose('pivot', c)
  assert.ok(check(m, { ...d, dimensions: { day: d.dimensions.day } }).blocked)
  assert.ok(check(m, d, c, { compare: true }).blocked)
  assert.ok(check({ ...m, columns: ['day'] }, d).problem)
  assert.ok(check({ ...m, metrics: ['amount', 'amount'] }, d).problem)
  assert.ok(check({ ...propose('line', example('bar')), metrics: ['expiry'] }, d).problem)
  c.filters = [{ field: 'brand', operator: 'eq', value: ['A'] }]
  const card = propose('scorecard', c)
  assert.ok(check(card, d, c, { sums: [] }).blocked)
  assert.equal(check(card, d, c, { sums: ['amount'] }).problem, '')
})
test('an independent chart keeps scoped filters, placement and other references', () => {
  const c = example('line')
  const panel = { kind: 'panels', key: 'a', box: { chart: c.id, mobileId: 'm', x: 23 } }
  const filter = { kind: 'filters', key: 'f', box: { scope: [c.id] } }
  const draft = { charts: { original: c }, items: [panel, filter] } as Draft
  const next = buildChart(propose('pivot', c), 'sales', c.id, c)
  const copy = replaceChart(draft, 'a', next, true, { pivot_1: 1 })
  assert.deepEqual(copy.items[0].box, { ...panel.box, chart: 'pivot_2' })
  assert.deepEqual(copy.items[1].box.scope, ['pivot_2'])
  assert.equal(copy.charts.original, c)
  assert.equal(copy.charts.pivot_2.type, 'pivot')
  const shared = replaceChart(
    { ...draft, items: [...draft.items, { ...draft.items[0], key: 'b' }] },
    'a',
    next,
    true,
    {},
  )
  assert.deepEqual(shared.items[1].box.scope, ['original', 'pivot_1'])
  assert.equal(shared.items[2].box.chart, c.id)
  assert.deepEqual(filter.box.scope, ['original'])
  assert.equal(replaceChart(draft, 'a', next, false, {}).charts.original.type, 'pivot')
})
