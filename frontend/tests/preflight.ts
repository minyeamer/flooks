import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspectDraft, validationTarget } from '../src/editor/inspectDraft.ts'
import { begin, type Session } from '../src/editor/model.ts'

function setup() {
  const frame = { x: 10, y: 10, width: 320, height: 240 }
  const dashboard = {
    id: 'sales',
    title: 'Sales',
    datePicker: frame,
    canvas: { width: 360, height: 640 },
    panels: [{ ...frame, chart: 'daily' }],
  }
  const chart = {
    id: 'daily',
    dataset: 'orders',
    type: 'table',
    rows: ['day'],
    metrics: ['count', 'amount'],
  }
  const s = {
    document: { dashboard, charts: { daily: chart } },
    usage: { daily: 3 },
    resolved: dashboard,
    datasets: {
      orders: {
        dimensions: { day: { label: '주문일' } },
        metrics: { count: { label: '수량' }, amount: { label: '결제액' } },
      },
    },
    availableCharts: { hidden: { title: '비공개 제목' } },
  } as unknown as Session
  const draft = begin(s)
  const key = draft.items.find((i) => i.box.chart)!.key
  draft.mobileLayout = {
    version: 1,
    gap: 8,
    canvas: s.resolved.canvas,
    sections: [{ title: '', rows: [[{ ref: key, frame }]] }],
  }
  return { s, draft, key }
}
test('review only placed charts, preserves draft and counts shared placements without report names', () => {
  const { s, draft, key } = setup()
  assert.deepEqual(inspectDraft(s, draft), [])
  draft.charts.daily = { ...draft.charts.daily, metrics: ['count'] }
  const before = structuredClone(draft)
  const notes = inspectDraft(s, draft)
  assert.deepEqual(draft, before)
  assert.deepEqual(
    notes.map((f) => [f.key, f.severity]),
    [
      [key, 'info'],
      [key, 'warning'],
    ],
  )
  assert.match(notes[0].message, /결제액/)
  assert.match(notes[1].message, /다른 대시보드 2곳/)
  assert.doesNotMatch(JSON.stringify(notes), /비공개/)
})
test('missing metric, pivot ordering and formatting errors identify the affected settings', () => {
  const { s, draft, key } = setup()
  const c = draft.charts.daily
  draft.charts.daily = {
    ...c,
    metrics: ['gone'],
    sort: { field: 'gone', direction: 'asc' },
    tableOptions: { levels: { day: { field: 'gone' } } },
    columnStyles: { gone: { width: 10 } },
  }
  const errors = inspectDraft(s, draft).filter((f) => f.severity === 'error')
  assert.deepEqual(
    errors.map((f) => f.tab),
    ['데이터', '데이터', '데이터', '스타일'],
  )
  assert.ok(errors.every((f) => f.key === key && f.message.includes('gone')))
  draft.charts.daily = c
  assert.deepEqual(inspectDraft(s, draft), [])
})
test('narrow mobile placement warns independently from mobile-only broken field references', () => {
  const { s, draft } = setup()
  const cell = draft.mobileLayout!.sections[0].rows[0][0]
  cell.frame = { ...cell.frame!, width: 70 }
  const notes = inspectDraft(s, draft)
  assert.deepEqual(
    notes.map((f) => [f.mobile, f.severity, f.tab]),
    [[true, 'warning', '배치']],
  )
  cell.format = { heatmap: { missing: '#abcdef' } }
  assert.ok(
    inspectDraft(s, draft).some(
      (f) => f.mobile && f.severity === 'error' && f.tab === '스타일',
    ),
  )
})

test('server errors link only to placed charts and never echo dependency names', () => {
  const { draft, key } = setup()
  assert.equal(validationTarget(draft, '[3] hidden: invalid'), undefined)
  const finding = validationTarget(draft, 'charts/a.json: [2] daily: invalid private-report')
  assert.equal(finding?.key, key)
  assert.doesNotMatch(JSON.stringify(finding), /private-report/)
})
