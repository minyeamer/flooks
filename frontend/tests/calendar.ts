import test from 'node:test'
import assert from 'node:assert/strict'
import { begin, addPeriod, changePeriod, serialize, type Session } from '../src/editor/model.ts'
import { removeSelected } from '../src/editor/canvas.ts'
import { resolveRanges } from '../src/utils/date.ts'

const box = { x: 0, y: 0, width: 260, height: 40 }
const dashboard = {
  datePicker: box,
  canvas: { width: 900, height: 500 },
  dateRanges: [
    { id: 'primary', label: 'A' },
    {
      id: 'secondary',
      label: 'B',
      relativeTo: 'primary',
      preset: 'previous_period',
      box: { ...box, x: 310 },
    },
  ],
  panels: [{ ...box, y: 80, chart: 'card', rangeId: 'primary', compareTo: 'secondary' }],
  filters: [{ ...box, y: 160, id: 'date', rangeId: 'secondary' }],
}
const s = { resolved: dashboard, document: { dashboard, charts: {} } } as unknown as Session
test('변수명을 변경하면 모든 참조와 배치가 유지된다', () => {
  const initial = begin(s)
  const renamed = changePeriod(
    changePeriod(initial, 'primary', { id: 'current' }),
    'secondary',
    { id: 'prior' },
  )
  const doc = serialize(s, renamed).dashboard
  assert.equal(doc.datePicker.rangeId, 'current')
  assert.equal(doc.dateRanges![1].relativeTo, 'current')
  assert.equal(doc.panels[0].rangeId, 'current')
  assert.equal(doc.panels[0].compareTo, 'prior')
  assert.equal(doc.filters[0].rangeId, 'prior')
  assert.deepEqual(doc.dateRanges![1].box, dashboard.dateRanges[1].box)
  assert.throws(() => changePeriod(renamed, 'prior', { id: 'current' }))
  assert.throws(() =>
    removeSelected(
      renamed,
      renamed.items.filter((i) => i.kind === 'period'),
    ),
  )
  assert.equal(dashboard.panels[0].rangeId, 'primary')
})
test('독립 기간 생성과 복제는 각각 고유한 ID와 위치를 갖는다', () => {
  const first = addPeriod(begin(s), s.resolved.canvas)
  const second = addPeriod(first, s.resolved.canvas, first.items.at(-1))
  const defs = serialize(s, second).dashboard.dateRanges!
  assert.equal(defs[2].relativeTo, undefined)
  assert.notEqual(defs[2].id, defs[3].id)
  assert.notDeepEqual(defs[2].box, defs[3].box)
  assert.equal(removeSelected(second, [second.items.at(-1)!]).dateRanges?.length, 3)
})
test('기본 기간도 다른 필터에 연결하고 독립 선택으로 전환할 수 있다', () => {
  const defs = [
    { id: 'a', label: 'A', relativeTo: 'b', preset: 'previous_period' as const },
    { id: 'b', label: 'B' },
  ]
  const b = { start: '2024-03-01', end: '2024-03-02' }
  assert.equal(resolveRanges(defs, b, { b }, 'UTC', 'a').a.start, '2024-02-28')
  assert.deepEqual(resolveRanges(defs, b, { b, a: b }, 'UTC', 'a').a, b)
})
