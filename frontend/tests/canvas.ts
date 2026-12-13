import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  arrange,
  translate,
  within,
  selectItems,
  expand,
  styleCards,
  removeSelected,
} from '../src/editor/canvas.ts'
import {
  clipboardJSON,
  pasteJSON,
  begin,
  operations,
  serialize,
  type Session,
} from '../src/editor/model.ts'

function example() {
  const canvas = { width: 1100, height: 550 }
  const panels = [20, 205, 415, 690, 905].map((x, n) => ({
    x,
    y: 100 + n * 15,
    width: 170,
    height: 98,
    chart: 'card' + n,
  }))
  const charts = Object.fromEntries(
    panels.map(({ chart }) => [
      chart,
      { id: chart, type: 'scorecard', dataset: 'demo', metric: 'amount', style: { padding: 8 } },
    ]),
  )
  const dashboard = {
    id: 'source',
    panels,
    canvas,
    datePicker: { x: 500, y: 5, width: 350, height: 40 },
  }
  const session = {
    document: { dashboard, charts, revision: 'a' },
    datasets: { demo: {} },
    usage: {},
    resolved: dashboard,
  } as unknown as Session
  const draft = begin(session)
  return { session, draft, canvas, list: draft.items.slice(1) }
}

test('align five cards in one change and distribute equal gaps without mutating the source', () => {
  const { draft, list, canvas } = example()
  const next = arrange(draft, list, 'top', canvas)
  assert.deepEqual(
    next.items.slice(1).map((i) => i.box.y),
    [100, 100, 100, 100, 100],
  )
  assert.deepEqual(
    draft.items.slice(1).map((i) => i.box.y),
    [100, 115, 130, 145, 160],
  )
  const even = arrange(next, next.items.slice(1), 'horizontal', canvas)
  assert.deepEqual(
    even.items.slice(1).map((i) => i.box.x),
    [20, 241, 463, 684, 905],
  )
  list[0].box.width = 200
  assert.ok(
    arrange(draft, list, 'size', canvas)
      .items.slice(1)
      .every((i) => i.box.width === 200 && i.box.x <= 900),
  )
})
test('selection rectangle, group expansion and shift toggle', () => {
  const { draft, list } = example()
  list[0].box.group = list[2].box.group = 'group'
  const selected = within(draft.items, { x: 18, y: 90, width: 50, height: 100 })
  assert.deepEqual(selected, [list[0].key, list[2].key])
  assert.deepEqual(selectItems(draft.items, selected, list[2].key, true), [])
  assert.equal(
    expand(
      list,
      list.map((i) => i.key),
    ).length,
    5,
  )
})
test('translate rigidly within bounds and snap to a nearby edge', () => {
  const { draft, list, canvas } = example()
  const moved = translate(draft, list, 400, 0, canvas)
  assert.deepEqual(
    moved.next.items.slice(1).map((i) => i.box.x),
    [45, 230, 440, 715, 930],
  )
  const snapped = translate(draft, [list[0]], 13, 0, canvas, 5)
  assert.equal(snapped.guides.x, 205)
  assert.equal(snapped.next.items[1].box.x, 35)
  list[0].box.locked = true
  assert.equal(translate(draft, list, 10, 0, canvas).next, draft)
  assert.equal(arrange(draft, list, 'top', canvas), draft)
  assert.equal(removeSelected(draft, list), draft)
})
test('style multiple cards without losing existing fields', () => {
  const { draft, list } = example()
  const styled = styleCards(draft, list, { valueSize: 31 })
  assert.ok(Object.values(styled.charts).every((c) => c.style.padding === 8 && c.style.valueSize === 31))
  assert.equal(draft.charts.card0.style.valueSize, undefined)
})
test('copy five cards to another board, remap groups and filter scope, preserve originals', () => {
  const { session, draft, list } = example()
  list.forEach((i) => (i.box.group = 'a'))
  draft.items.push({
    kind: 'filters',
    key: 'k',
    box: { x: 10, y: 10, width: 80, height: 40, id: 'q', scope: ['card1'] },
  })
  const clip = clipboardJSON(draft, draft.items)
  const target = {
    ...session,
    availableCharts: draft.charts,
    document: {
      ...session.document,
      charts: {},
      dashboard: { ...session.document.dashboard, id: 'target', panels: [] },
    },
  }
  const copied = pasteJSON(begin(target), target, clip)
  const body = serialize(target, copied)
  assert.equal(body.dashboard.panels.length, 5)
  assert.deepEqual(body.dashboard.filters[0].scope, ['card1_1'])
  assert.equal(body.dashboard.filters[0].dataset, 'demo')
  assert.equal(new Set(body.dashboard.panels.map((i) => i.group)).size, 1)
  assert.notEqual(body.dashboard.panels[0].group, 'a')
  assert.deepEqual(
    operations(target, body).map((o) => o.action),
    [...Array(5).fill('create'), 'replace'],
  )
  assert.equal(list[0].box.chart, 'card0')
  assert.throws(() => pasteJSON(draft, session, '{}'))
  assert.throws(() => pasteJSON(draft, { ...session, datasets: {} }, clip))
  assert.throws(() => removeSelected(draft, list))
})
