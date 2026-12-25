import { test } from 'node:test'
import assert from 'node:assert/strict'
import { narrowScreen, mobileRows, reportLayout } from '../src/utils/mobile.ts'
import { begin, serialize, operations } from '../src/editor/model.ts'

test('mobile width and touch landscape', () => {
  for (const w of [360, 390, 768]) assert(narrowScreen(w, false))
  assert(narrowScreen(844, true))
  assert(!narrowScreen(844, false))
  assert(!narrowScreen(1280, true))
})

test('mobile layout preserves desktop order and distinct repeated chart placements', () => {
  const panels = ['line', 'scorecard', 'scorecard', 'pivot'].map((chart, i) => ({
    id: 'panel' + i,
    chart,
    x: 400 - i * 100,
    y: 10,
    width: 100,
    height: 120,
  }))
  const layout = mobileRows(panels, (p) => p.chart)
  assert.deepEqual(
    layout.map((r) => r.index),
    [2, 1, 3, 0],
  )
  const dashboard = { id: 'test', panels, datePicker: { x: 0, y: 0, width: 300, height: 40 } }
  const charts = Object.fromEntries(panels.map(({ chart }) => [chart, { id: chart }]))
  const session = { document: { dashboard, charts, revision: 'test' }, resolved: dashboard }
  const draft = begin(session)
  const item = draft.items.find((i) => i.box.id === 'panel1')
  item.box = { ...item.box, mobile: { order: 1, height: 185 } }
  const other = draft.items.find((i) => i.box.id === 'panel2')
  other.box = { ...other.box, mobile: { hidden: true } }
  const saved = serialize(session, draft)
  assert.deepEqual(
    operations(session, saved).map((op) => op.resource),
    ['dashboard'],
  )
  const restored = serialize(
    session,
    begin({ ...session, document: JSON.parse(JSON.stringify(saved)) }),
  )
  assert.deepEqual(
    restored.dashboard.panels.map(({ mobile, ...p }) => p),
    panels,
  )
  const rows = mobileRows(restored.dashboard.panels, (p) => p.chart).filter((r) => !r.hidden)
  assert.deepEqual(
    rows.map((r) => r.index),
    [1, 3, 0],
  )
  assert.equal(rows[0].height, 185)
})

test('compact navigation stays reachable across layout overrides and tablet sizes', () => {
  for (const width of [320, 360, 390, 500, 768, 769, 844, 1024, 1240, 1440]) {
    const auto = reportLayout(width, false, 'auto', 1680)
    assert.equal(auto.mobile, width <= 768)
    assert.equal(auto.compact, width <= 1240)
    const desktop = reportLayout(width, true, 'desktop', 1680)
    assert(!desktop.mobile)
    assert(desktop.scale * 1680 <= width)
    assert.equal(desktop.compact, width <= 1240)
    const phone = reportLayout(width, false, 'mobile', 1680)
    assert(phone.mobile && phone.compact)
  }
  assert(reportLayout(844, true, 'auto', 1500).mobile)
  assert.equal(reportLayout(1920, false, 'auto', 1500).scale, 1)
})
