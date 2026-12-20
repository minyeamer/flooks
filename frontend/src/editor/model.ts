import type { Box, Config, Definition, FilterDef, Selection } from '../types'

type Board = Config['dashboard']
type Document = Pick<Config, 'dashboard' | 'charts'> & { revision: string }
export type Session = {
  parameterNames?: Record<string, string[]>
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
  box: Board['datePicker'] &
    Partial<FilterDef & Board['texts'][number] & { chart: string; compareTo: string }>
}
export type Draft = {
  dateRanges?: Board['dateRanges']
  presets?: Board['presets']
  items: Item[]
  charts: Config['charts']
}
export const key = () => crypto.randomUUID()
export function begin(s: Session): Draft {
  const { dashboard: d, charts } = s.document
  const items: Item[] = []
  for (const kind of ['texts', 'datePicker', 'filters', 'panels'] as const) {
    const boxes =
      kind === 'datePicker' ? [d.datePicker ?? s.resolved.datePicker] : (d[kind] ?? [])
    for (const box of boxes) items.push({ key: key(), kind, box })
  }
  return {
    items,
    dateRanges: d.dateRanges,
    presets: d.presets,
    charts: { ...s.availableCharts, ...charts },
  }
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
  if (draft.dateRanges) dashboard.dateRanges = draft.dateRanges
  if (draft.presets) dashboard.presets = draft.presets
  const list = (k: Kind) => draft.items.filter((i) => i.kind === k).map((i) => i.box)
  const date = list('datePicker')[0]
  if (dashboard.datePicker || date !== s.resolved.datePicker) dashboard.datePicker = date
  for (const k of ['panels', 'filters', 'texts'] as const) {
    const boxes = list(k)
    if (dashboard[k] || boxes.length) Object.assign(dashboard, { [k]: boxes })
  }
  const charts = Object.fromEntries(
    dashboard.panels.map((p) => [p.chart, draft.charts[p.chart]]),
  )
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
  return { dateRange: sel.dateRange, batch: sel.batch, filters }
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
    type: c.type,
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

export function move(
  b: Box,
  dx: number,
  dy: number,
  corner: string,
  canvas: Board['canvas'],
): Box {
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

// 사용자 파일에서 생략한 속성은 그대로 두고 실제로 바뀐 문서만 전송한다.
export function operations(s: Session, body: Document) {
  const ops: { action: string; resource: string; id: string; data: Definition | Board }[] = []
  for (const [id, data] of Object.entries(body.charts)) {
    const old = s.document.charts[id] ?? s.availableCharts?.[id]
    if (JSON.stringify(old) !== JSON.stringify(data))
      ops.push({ action: old ? 'replace' : 'create', resource: 'chart', id, data })
  }
  if (JSON.stringify(s.document.dashboard) !== JSON.stringify(body.dashboard))
    ops.push({
      action: 'replace',
      resource: 'dashboard',
      id: body.dashboard.id,
      data: body.dashboard,
    })
  return ops
}

// 조회 기간 선택기는 보고서마다 하나만 존재한다.
export function clipboardJSON(draft: Draft, selected: Item[]) {
  const first = draft.items.find((i) => i.box.chart)?.box.chart
  const items = draft.items
    .filter((i) => selected.includes(i) && i.kind !== 'datePicker')
    .map(({ kind, box }) => ({
      kind,
      box:
        kind === 'filters' && !box.dataset && first
          ? { ...box, dataset: draft.charts[first].dataset }
          : box,
    }))
  if (!items.length) throw Error('복사할 요소를 선택하세요.')
  const charts = Object.fromEntries(
    items.flatMap(({ box: b }) => (b.chart ? [[b.chart, draft.charts[b.chart]]] : [])),
  )
  return JSON.stringify({ format: 'flooks/1', items, charts }, null, 2)
}

export function pasteJSON(draft: Draft, s: Session, text: string, duplicate = false): Draft {
  if (text.length > 4194304) throw Error('클립보드가 너무 큽니다.')
  const input = JSON.parse(text)
  if (
    input?.format !== 'flooks/1' ||
    !Array.isArray(input.items) ||
    !input.items.length ||
    input.items.length > 500
  )
    throw Error('Flooks에서 복사한 JSON을 사용하세요.')
  const charts = { ...draft.charts }
  const remap = new Map<string, string>(),
    groups = new Map<string, string>()
  const filters = new Set(draft.items.map((i) => i.box.id))
  const copied: Item[] = input.items.map(({ kind, box }: Item) => {
    if (
      !['texts', 'filters', 'panels'].includes(kind) ||
      !box ||
      typeof box !== 'object' ||
      ![box.x ?? 0, box.y ?? 0, box.width, box.height].every(Number.isSafeInteger) ||
      box.width <= 0 ||
      box.height <= 0 ||
      (kind === 'panels') !== !!box.chart
    )
      throw Error('배치 정보가 올바르지 않습니다.')
    const next = { ...box, x: box.x ?? 0, y: box.y ?? 0 }
    if (box.group) {
      if (!groups.has(box.group)) groups.set(box.group, key())
      next.group = groups.get(box.group)
    }
    if (box.chart) {
      if (box.id) {
        next.id = fresh('panel', Object.fromEntries([...filters].map((k) => [k, true])))
        filters.add(next.id)
      }
      const source = box.chart
      const c = input.charts?.[source]
      if (!c || c.id !== source || !Object.hasOwn(s.datasets, c.dataset))
        throw Error('차트에 필요한 데이터셋을 찾을 수 없습니다.')
      if (!remap.has(source)) {
        const id = fresh(source, { ...s.usage, ...charts })
        remap.set(source, id)
        charts[id] = { ...c, id }
      }
      next.chart = remap.get(source)
    }
    if (kind === 'filters') {
      next.id = fresh('filter', Object.fromEntries([...filters].map((k) => [k, true])))
      filters.add(next.id)
    }
    return { key: key(), kind, box: next }
  })
  const { width, height } = s.resolved.canvas
  const dx = Math.min(20, width - Math.max(...copied.map((i) => i.box.x + i.box.width)))
  const dy = Math.min(20, height - Math.max(...copied.map((i) => i.box.y + i.box.height)))
  for (const { box: b } of copied) {
    b.x += dx
    b.y += dy
    if (b.x < 0 || b.y < 0) throw Error('복사한 영역이 캔버스보다 큽니다.')
    if (b.scope?.length) {
      b.scope = b.scope.map((id) => remap.get(id) ?? id)
      const existing = draft.items.map((i) => i.box.chart)
      if (
        b.scope.some((id) => !existing.includes(id) && !copied.some((i) => i.box.chart === id))
      )
        throw Error('필터가 참조하는 차트도 함께 복사하세요.')
    }
  }
  const original = duplicate
    ? draft.items.map((i) => {
        const scope = i.box.scope
        const extra = scope?.flatMap((k) => (remap.has(k) ? [remap.get(k)!] : []))
        return extra?.length ? { ...i, box: { ...i.box, scope: [...scope!, ...extra] } } : i
      })
    : draft.items
  return { ...draft, charts, items: [...original, ...copied] }
}
