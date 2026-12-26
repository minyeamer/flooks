import { test } from 'node:test'
import assert from 'node:assert/strict'
import { begin, serialize, operations, changePeriod, placeChart } from '../src/editor/model.ts'
import { autoLayout, detach, moveCell } from '../src/editor/layout.ts'
import { viewSchema } from '../src/utils/analysis.ts'
import { panelKeys } from '../src/utils/date.ts'

function session() {
  const box = { x: 1, y: 10, width: 100, height: 80 }
  const dashboard = {
    id: 'demo',
    canvas: { width: 1200, height: 900 },
    datePicker: box,
    filters: [{ ...box, id: 'brand' }],
    texts: [{ ...box, text: 'note' }],
    panels: [
      { ...box, id: 'named', chart: 'a' },
      { ...box, chart: 'a', mobile: { order: 1, height: 140 } },
      { ...box, chart: 'a', mobile: { hidden: true } },
    ],
  }
  return {
    resolved: dashboard,
    document: { dashboard, charts: { a: { id: 'a', type: 'scorecard' } }, revision: '1' },
  }
}

test('custom mobile layout preserves desktop coordinates, saved views and panel sorting keys', () => {
  const s = session(),
    d = begin(s)
  assert.equal(d.mobileLayout, undefined)
  d.mobileLayout = autoLayout(d)
  const saved = serialize(s, d)
  const rows = saved.dashboard.mobileLayout.sections.at(-1).rows
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0], [
    { ref: 'panels:' + saved.dashboard.panels[1].mobileId, height: 140 },
    { ref: 'panels:named', height: 104 },
  ])
  assert.deepEqual(
    saved.dashboard.panels.map(({ mobileId, ...rest }) => rest),
    s.document.dashboard.panels,
  )
  assert.equal(viewSchema(saved), viewSchema(s.document))
  assert.deepEqual(panelKeys(saved.dashboard.panels), panelKeys(s.document.dashboard.panels))
  assert.deepEqual(
    operations(s, saved).map((o) => o.resource),
    ['dashboard'],
  )
  const loaded = { document: JSON.parse(JSON.stringify(saved)), resolved: saved.dashboard }
  const restored = begin(loaded)
  assert.deepEqual(serialize(loaded, restored), saved)
  const extra = placeChart(restored, 'a', saved.dashboard.canvas)
  assert.deepEqual(
    serialize(loaded, extra).dashboard.mobileLayout,
    saved.dashboard.mobileLayout,
  )
})

test('move, pair, remove and rename referenced period', () => {
  const s = session(),
    d = begin(s)
  d.mobileLayout = autoLayout(d)
  const sections = d.mobileLayout.sections
  const ref = sections[2].rows[0][0].ref
  moveCell(d.mobileLayout, ref, 0, 0, true)
  assert.equal(sections[0].rows[0].length, 2)
  assert.equal(sections[2].rows.length, 0)
  moveCell(d.mobileLayout, ref, 1, 0)
  assert.equal(sections[1].rows[0][0].ref, ref)
  detach(d.mobileLayout, new Set([ref]))
  assert.equal(sections[1].rows.length, 1)
  const renamed = changePeriod(d, 'primary', { id: 'sales' })
  assert.equal(
    serialize(s, renamed).dashboard.mobileLayout.sections[0].rows[0][0].ref,
    'period:sales',
  )
})
