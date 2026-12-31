import { test } from 'node:test'
import assert from 'node:assert/strict'
import { begin, serialize, placeChart } from '../src/editor/model.ts'
import {
  cells,
  freeLayout,
  project,
  projectCharts,
  storeFree,
} from '../src/editor/freeLayout.ts'

function setup() {
  const box = { x: 10, y: 10, width: 148, height: 100 }
  const dashboard = {
    id: 'demo',
    canvas: { width: 1200, height: 900 },
    datePicker: box,
    panels: [
      { ...box, id: 'one', chart: 'a', locked: true, group: 'desktop' },
      { ...box, id: 'two', chart: 'a', x: 200 },
    ],
  }
  const session = {
    resolved: dashboard,
    document: {
      dashboard,
      charts: { a: { id: 'a', type: 'scorecard', title: 'PC' } },
      revision: 'X',
    },
  }
  const source = begin(session)
  const layout = freeLayout(source, dashboard.id, '#ffffff')
  const keys = [source.items[1].key]
  const view = { ...project(source, layout), charts: projectCharts(source, layout, keys) }
  return { session, source, layout, keys, view, canvas: dashboard.canvas }
}

test('mobile geometry and presentation stay local to one instance of a reused chart', () => {
  const { session, source, keys, view, canvas } = setup()
  const next = {
    ...view,
    items: view.items.map((i) =>
      keys.includes(i.key) ? { ...i, box: { ...i.box, x: 8, y: 18 } } : i,
    ),
    charts: { a: { ...view.charts.a, title: 'Phone', style: { valueSize: 22 }, decimals: 2 } },
  }
  const saved = storeFree(source, view, next, keys, canvas)
  const document = JSON.parse(JSON.stringify(serialize(session, saved)))
  assert.deepEqual(document.charts, session.document.charts)
  assert.deepEqual(document.dashboard.panels, session.document.dashboard.panels)
  assert.equal(source.mobileLayout, undefined)
  const restored = begin({ ...session, document })
  const layout = restored.mobileLayout!
  const mobile = project(restored, layout)
  assert.equal(mobile.items[1].box.x, 8)
  assert.equal(mobile.items[1].box.locked, undefined)
  assert.equal(mobile.items[1].box.group, undefined)
  const chart = (index: number) => projectCharts(restored, layout, [mobile.items[index].key]).a
  assert.equal(chart(1).title, 'Phone')
  assert.equal(chart(1).style?.valueSize, 22)
  assert.equal(chart(1).decimals, 2)
  assert.equal(chart(2).title, 'PC')
  assert.equal(chart(2).style, undefined)
})

test('adding a chart from the mobile canvas creates a mobile-only panel', () => {
  const { source, layout, view, canvas } = setup()
  const next = placeChart(view, 'a', layout.canvas!)
  const saved = storeFree(source, view, next, [], canvas)
  assert.equal(saved.items.at(-1)?.box.mobileOnly, true)
  assert.equal(cells(saved.mobileLayout).at(-1)?.ref, saved.items.at(-1)?.key)
  assert.equal(cells(saved.mobileLayout).at(-1)?.frame?.x, next.items.at(-1)?.box.x)
})

test('mobile goal and legend round-trip without changing the shared chart or another placement', () => {
  const { session, source, view, keys, canvas } = setup()
  const targetLine = { enabled: true, value: 56, label: '목표' }
  const chart = { ...view.charts.a, targetLine, legend: { position: 'bottom' } }
  const next = { ...view, charts: { a: chart }, dimensionColors: { brand: { A: '#123456' } } }
  const saved = storeFree(source, view, next, keys, canvas)
  const document = JSON.parse(JSON.stringify(serialize(session, saved)))
  assert.deepEqual(document.charts, session.document.charts)
  const restored = begin({ ...session, document })
  assert.deepEqual(restored.dimensionColors, next.dimensionColors)
  const local = projectCharts(restored, restored.mobileLayout, [restored.items[1].key]).a
  assert.deepEqual(local.targetLine, targetLine)
  assert.equal(local.legend.position, 'bottom')
  assert.equal(
    projectCharts(restored, restored.mobileLayout, [restored.items[2].key]).a.targetLine,
    undefined,
  )
})
