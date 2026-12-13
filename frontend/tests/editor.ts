import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  begin,
  operations,
  serialize,
  move,
  clipboardJSON,
  pasteJSON,
  signature,
  type Session,
} from '../src/editor/model.ts'

function example() {
  const box = { x: 10, y: 10, width: 90, height: 40 }
  const dashboard = {
    id: 'dash',
    panels: [
      { ...box, chart: 'a' },
      { ...box, x: 140, chart: 'a' },
    ],
    filters: [{ ...box, id: 'scope', scope: ['a'] }],
  }
  return {
    document: { dashboard, revision: 'v', charts: { a: { id: 'a', metric: 'value', dataset: 'demo' } } },
    datasets: { demo: {} },
    usage: { a: 2, a_1: 1 },
    resolved: { canvas: { width: 500, height: 300 }, datePicker: box },
  } as unknown as Session
}
test('preserve raw documents, implicit defaults and separate placement keys', () => {
  const session = example()
  const draft = begin(session)
  const panels = draft.items.filter((i) => i.kind === 'panels')
  assert.notEqual(panels[0].key, panels[1].key)
  assert.deepEqual(serialize(session, draft), session.document)
  const next = pasteJSON(draft, session, clipboardJSON(draft, [panels[0]]), true)
  const saved = serialize(session, next)
  assert.equal(saved.dashboard.panels.at(-1)?.chart, 'a_2')
  assert.deepEqual(saved.dashboard.filters[0].scope, ['a', 'a_2'])
  assert.equal(saved.charts.a_2.id, 'a_2')
  assert.deepEqual(serialize(session, draft), session.document)
  assert.equal(signature(saved.charts.a), signature({ ...saved.charts.a, title: 'label' }))
  assert.notEqual(signature(saved.charts.a), signature({ ...saved.charts.a, metric: 'quantity' }))
})
test('bound movement and corner resize to the canvas', () => {
  const box = { x: 20, y: 30, width: 80, height: 70 }
  const canvas = { width: 240, height: 160 }
  assert.deepEqual(move(box, 300, -50, '', canvas), { ...box, x: 160, y: 0 })
  assert.deepEqual(move(box, -25, 10, 'nw', canvas), { x: 0, y: 40, width: 100, height: 60 })
  assert.deepEqual(move(box, 200, -90, 'se', canvas), { ...box, width: 220, height: 1 })
})
test('send only changed resources in a single API batch', () => {
  const s = example()
  const draft = begin(s)
  assert.deepEqual(operations(s, serialize(s, draft)), [])
  const panel = draft.items.find((i) => i.box.chart)!
  const copy = pasteJSON(draft, s, clipboardJSON(draft, [panel]), true)
  assert.deepEqual(
    operations(s, serialize(s, copy)).map((op) => [op.action, op.id]),
    [
      ['create', 'a_2'],
      ['replace', 'dash'],
    ],
  )
  const styled = { ...draft, charts: { a: { ...draft.charts.a, title: 'Updated' } } }
  assert.deepEqual(
    operations(s, serialize(s, styled)).map((op) => op.id),
    ['a'],
  )
})
