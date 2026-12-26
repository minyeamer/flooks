import type { MobileLayout } from '../types'

type Entry = {
  ref: string
  note?: boolean
  chart?: string
  period?: string
  filter?: string
  legacy?: boolean
}
export function suggestedLayout(entries: Entry[], id: string): MobileLayout | undefined {
  if (entries.some((e) => e.legacy)) return
  const charts = entries.filter((e) => e.chart)
  const has = (...ids: string[]) => ids.every((id) => charts.some((c) => c.chart === id))
  const sections: MobileLayout['sections'] = []
  const periods = entries.filter((e) => e.period)
  const used = new Set<string>()
  function section(title: string, items: Entry[], collapsed = false, pair = false) {
    const rows: MobileLayout['sections'][number]['rows'] = []
    for (const { ref } of items) {
      if (used.has(ref)) continue
      used.add(ref)
      if (pair && rows.at(-1)?.length === 1) rows.at(-1)!.push({ ref })
      else rows.push([{ ref }])
    }
    if (rows.length) sections.push({ title, rows, collapsed })
  }
  const list = (...ids: string[]) => ids.flatMap((id) => charts.filter((c) => c.chart === id))
  section('', periods)
  if (id === 'sales_summary' && has('payment_amount', 'profit', 'roi', 'orders')) {
    section('', list('payment_amount', 'profit', 'orders', 'roi'), false, true)
    section('최근 추이', list('trend_brand', 'trend_shop'))
    section(
      '광고비',
      charts.filter((c) => c.chart!.startsWith('ad_')),
      true,
      true,
    )
    section('쇼핑몰 상세', list('payment_by_shop'), true)
    section(
      '매출과 비용',
      list(
        'unit_quantity',
        'supply_amount',
        'margin_amount',
        'expense',
        'supply_cost',
        'delivery_fee',
        'payment_naver',
        'payment_coupang',
      ),
      true,
      true,
    )
  } else if (
    id === 'sales_comparison' &&
    has('compare_payment_amount', 'compare_daily') &&
    periods.length === 2
  ) {
    for (const id of new Set(charts.map((c) => c.chart!))) {
      const pair = list(id)
      if (pair.length === 2 && id !== 'compare_detail') section('', pair, false, true)
    }
    section('일별 추이', list('compare_daily'))
    section(
      '결제금액 증감',
      charts.filter((c) => /compare_(brand|shop|product)$/.test(c.chart!)),
    )
    section('매출 내역', list('compare_detail'), true)
  } else if (id === 'stock_expiry' && has('stock_expired', 'stock_slow', 'stock_detail')) {
    section('위험 재고', list('stock_expired', 'stock_slow'), false, true)
    section(
      '품목 검색',
      entries.filter((e) => e.filter === 'keyword_search' || e.filter === 'product_name'),
    )
    section('재고 내역', list('stock_summary', 'stock_detail'))
  } else return
  section('추가 지표', charts, true)
  section(
    '대시보드 설명',
    entries.filter((e) => e.note),
    true,
  )
  return { version: 1, gap: 12, sections }
}
