import type { Box, Config, Definition, FilterDef, Selection } from '../types'

type Board = Config['dashboard']
type Document = Pick<Config, 'dashboard' | 'charts'> & { revision: string }
export type Session = {
  availableCharts?: Config['charts']
  document: Document
  datasets: Config['datasets']
  usage: Record<string, number>
  resolved: Board
}
export type Kind = 'panels' | 'texts' | 'filters' | 'datePicker'
export type Item = {
  key: string
  kind: Kind
  box: Box & Partial<FilterDef & Board['texts'][number] & { chart: string }>
}
export type Draft = { items: Item[]; charts: Config['charts'] }
export const key = () => crypto.randomUUID()
export function begin(s: Session): Draft {
  const { dashboard: d, charts } = s.document
  const items: Item[] = []
  for (const kind of ['texts', 'datePicker', 'filters', 'panels'] as const) {
    const boxes = kind === 'datePicker' ? [d.datePicker ?? s.resolved.datePicker] : (d[kind] ?? [])
    for (const box of boxes) items.push({ key: key(), kind, box })
  }
  return { items, charts: { ...s.availableCharts, ...charts } }
}

export function placeChart(draft: Draft, id: string, canvas: Board['canvas']): Draft {
  const card = draft.charts[id].type === 'scorecard'
  const width = Math.min(canvas.width, card ? 220 : 460)
  const height = Math.min(canvas.height, card ? 96 : 260)
  const offset = (draft.items.filter((i) => i.kind === 'panels').length % 10) * 18
  const box = {
    chart: id,
    width,
    height,
    x: Math.min(12 + offset, canvas.width - width),
    y: Math.min(72 + offset, canvas.height - height),
  }
  return { ...draft, items: [...draft.items, { kind: 'panels', key: key(), box }] }
}

export function serialize(s: Session, draft: Draft) {
  const dashboard = { ...s.document.dashboard }
  const list = (k: Kind) => draft.items.filter((i) => i.kind === k).map((i) => i.box)
  const date = list('datePicker')[0]
  if (dashboard.datePicker || date !== s.resolved.datePicker) dashboard.datePicker = date
  for (const k of ['panels', 'filters', 'texts'] as const) {
    const boxes = list(k)
    if (dashboard[k] || boxes.length) Object.assign(dashboard, { [k]: boxes })
  }
  const charts = Object.fromEntries(dashboard.panels.map((p) => [p.chart, draft.charts[p.chart]]))
  return { dashboard, charts, revision: s.document.revision }
}

export function selectionFor(s: Session, draft: Draft, sel: Selection): Selection {
  const filters: Selection['filters'] = {}
  for (const { kind, box: f } of draft.items)
    if (kind === 'filters') {
      const original = s.document.dashboard.filters?.find((v) => v.id === f.id)
      const same =
        original &&
        original.field === f.field &&
        original.operator === f.operator &&
        JSON.stringify(original.default) === JSON.stringify(f.default)
      filters[f.id!] = (same ? sel.filters[f.id!] : undefined) ?? f.default ?? []
    }
  return { dateRange: sel.dateRange, filters }
}

export function signature(c: Definition) {
  const {
    dataset,
    metric,
    filters,
    x,
    y,
    series,
    metrics,
    rows,
    columns,
    denominator,
    sort,
    timeRange,
  } = c
  return JSON.stringify({
    dataset,
    metric,
    filters,
    x,
    y,
    series,
    metrics,
    rows,
    columns,
    denominator,
    sort,
    timeRange,
  })
}

export function move(b: Box, dx: number, dy: number, corner: string, canvas: Board['canvas']): Box {
  const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
  const right = b.x + b.width,
    bottom = b.y + b.height
  if (!corner)
    return {
      ...b,
      x: clamp(b.x + dx, 0, canvas.width - b.width),
      y: clamp(b.y + dy, 0, canvas.height - b.height),
    }
  const x = corner.includes('w') ? clamp(b.x + dx, 0, right - 1) : b.x
  const y = corner.includes('n') ? clamp(b.y + dy, 0, bottom - 1) : b.y
  return {
    ...b,
    x,
    y,
    width: (corner.includes('e') ? clamp(right + dx, x + 1, canvas.width) : right) - x,
    height: (corner.includes('s') ? clamp(bottom + dy, y + 1, canvas.height) : bottom) - y,
  }
}

export function fresh(prefix: string, used: object) {
  for (let i = 1; ; i++) if (!(prefix + '_' + i in used)) return prefix + '_' + i
}

export function copyItem(draft: Draft, item: Item, s: Session): Draft {
  const box = { ...item.box, ...move(item.box, 20, 20, '', s.resolved.canvas) }
  let { charts, items } = draft
  if (box.chart) {
    const source = box.chart
    const id = fresh(source, { ...s.usage, ...charts })
    charts = { ...charts, [id]: { ...charts[source], id } }
    box.chart = id
    items = items.map((i) =>
      i.box.scope?.includes(source) ? { ...i, box: { ...i.box, scope: [...i.box.scope, id] } } : i,
    )
  }
  if (item.kind === 'filters')
    box.id = fresh('filter', Object.fromEntries(items.map((i) => [i.box.id, true])))
  return { charts, items: [...items, { key: key(), kind: item.kind, box }] }
}

// 사용자 파일에서 생략한 속성은 그대로 두고 실제로 바뀐 문서만 전송한다.
export function operations(s: Session, body: Document) {
  const ops: { action: string; resource: string; id: string; data: Definition | Board }[] = []
  for (const [id, data] of Object.entries(body.charts)) {
    const old = s.document.charts[id] ?? s.availableCharts?.[id]
    if (JSON.stringify(old) !== JSON.stringify(data))
      ops.push({ action: old ? 'replace' : 'create', resource: 'chart', id, data })
  }
  if (JSON.stringify(s.document.dashboard) !== JSON.stringify(body.dashboard))
    ops.push({ action: 'replace', resource: 'dashboard', id: body.dashboard.id, data: body.dashboard })
  return ops
}
