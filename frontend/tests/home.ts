import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, imported, link, matches, type Entry } from '../src/home/library.ts'
import { begin, placeChart, serialize, operations, type Session } from '../src/editor/model.ts'

test('place a shared chart on an empty board without creating a duplicate', () => {
  const dashboard = blank('demo', 'Demo', 800, 600)
  const s = {
    document: { revision: 'v1', dashboard, charts: {} },
    resolved: { ...dashboard, datePicker: { width: 352, height: 44 } },
    availableCharts: { card: { id: 'card', type: 'scorecard' }, other: { id: 'other' } },
  } as unknown as Session
  const draft = begin(s)
  assert.deepEqual(operations(s, serialize(s, draft)), [])
  const attached = placeChart(draft, 'card', dashboard.canvas)
  const body = serialize(s, attached)
  assert.equal(body.dashboard.panels[0].chart, 'card')
  assert.deepEqual(Object.keys(body.charts), ['card'])
  assert.deepEqual(
    operations(s, body).map((v) => v.id),
    ['demo'],
  )
  const changed = {
    ...attached,
    charts: { ...attached.charts, card: { ...attached.charts.card, title: 'New' } },
  }
  assert.equal(operations(s, serialize(s, changed))[0].action, 'replace')
  assert.deepEqual(dashboard.panels, [])
})
test('resource links and search preserve dashboard ids', () => {
  assert.equal(link('dashboard', 'demo'), '?dashboard=demo')
  assert.equal(link('chart', 'metric'), '?home=chart&id=metric')
  const entry = { id: 'demo', name: '샘플', info: 'chart' } as Entry
  assert.ok(matches(entry, '샘'))
  assert.ok(matches(entry, ' DEMO '))
  assert.ok(!matches(entry, 'missing'))
})
test('imports create resources without overwriting existing ids', () => {
  assert.deepEqual(
    imported('chart', [{ id: 'a' }, { id: 'b' }]).map((v) => v.action),
    ['create', 'create'],
  )
  assert.throws(() => imported('chart', []))
  assert.throws(() => imported('dataset', { id: '../invalid' }))
  assert.throws(() => imported('dashboard', [{ id: 'a' }]))
})
