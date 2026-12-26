import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { suggestedLayout } from '../src/utils/mobilePreset.ts'
import { begin, serialize } from '../src/editor/model.ts'

const items = (...names: string[]) => names.map((chart, i) => ({ ref: 'panels:' + i, chart }))
test('sales overview prioritizes four KPIs and leaves ads and shop detail folded', () => {
  const entries = items(
    'orders',
    'roi',
    'ad_cost',
    'payment_by_shop',
    'profit',
    'payment_amount',
    'trend_shop',
    'profit',
  )
  const layout = suggestedLayout(
    [{ ref: 'period:primary', period: 'primary' }, ...entries],
    'sales_summary',
  )
  const refs = layout.sections.flatMap((s) => s.rows.flat().map((c) => c.ref))
  assert.deepEqual(refs.slice(0, 4), ['period:primary', 'panels:5', 'panels:4', 'panels:7'])
  assert.equal(new Set(refs).size, entries.length + 1)
  assert(
    layout.sections
      .filter((s) => ['광고비', '쇼핑몰 상세'].includes(s.title))
      .every((s) => s.collapsed),
  )
  assert.equal(suggestedLayout(entries, 'other'), undefined)
  assert.equal(
    suggestedLayout([...entries, { ref: 'unplaced', legacy: true }], 'sales_summary'),
    undefined,
  )
})
test('comparison pairs metric instances while keeping detail tables separate', () => {
  const layout = suggestedLayout(
    [
      { ref: 'a', period: 'a' },
      { ref: 'b', period: 'b' },
      ...items(
        'compare_payment_amount',
        'compare_detail',
        'compare_payment_amount',
        'compare_detail',
        'compare_daily',
      ),
    ],
    'sales_comparison',
  )
  assert.deepEqual(layout.sections[1].rows, [[{ ref: 'panels:0' }, { ref: 'panels:2' }]])
  assert.equal(layout.sections.at(-1).rows.length, 2)
  assert.equal(layout.sections.at(-1).collapsed, true)
})
test('inventory puts risk before item filters and detail', () => {
  const layout = suggestedLayout(
    [
      ...items('stock_detail', 'stock_slow', 'stock_expired'),
      { ref: 'item', filter: 'product_name' },
    ],
    'stock_expiry',
  )
  assert.deepEqual(
    layout.sections.map((s) => s.title),
    ['위험 재고', '품목 검색', '재고 내역'],
  )
})
for (const id of ['inventory', 'sales_comparison', 'sales_summary']) {
  test(id + ' mobile sample has stable references and covers every panel once', () => {
    const dashboard = JSON.parse(
      readFileSync(
        new URL('../../examples/config/dashboards/' + id + '.json', import.meta.url),
        'utf8',
      ),
    )
    const session = {
      resolved: { ...dashboard, datePicker: dashboard.datePicker ?? {} },
      document: { dashboard, charts: {} },
    }
    const saved = serialize(session, begin(session)).dashboard
    assert.deepEqual(saved.mobileLayout, dashboard.mobileLayout)
    const panels = saved.mobileLayout.sections
      .flatMap((s) => s.rows.flat().map((c) => c.ref))
      .filter((r) => r.startsWith('panels:'))
    assert.deepEqual(
      panels.sort(),
      dashboard.panels.map((p) => 'panels:' + (p.id || p.mobileId)).sort(),
    )
  })
}
