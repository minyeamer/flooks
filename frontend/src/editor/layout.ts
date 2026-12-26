import { suggestedLayout } from '../utils/mobilePreset.ts'
import type { MobileLayout, MobileCell } from '../types'
import type { Item, Draft } from './model'
import { mobileRows } from '../utils/mobile.ts'

export function itemRef({ kind, box }: Item) {
  if (kind === 'datePicker') return 'period:' + (box.rangeId || 'primary')
  return kind + ':' + (box.id || box.mobileId)
}

export function identify(i: Item): Item {
  if ((i.kind !== 'panels' && i.kind !== 'texts') || i.box.id || i.box.mobileId) return i
  return { ...i, box: { ...i.box, mobileId: 'm_' + i.key.replaceAll('-', '_') } }
}

export function remap(layout: MobileLayout, items: Item[], reading = false): MobileLayout {
  const keys = new Map(items.map((i) => (reading ? [itemRef(i), i.key] : [i.key, itemRef(i)])))
  return {
    ...layout,
    sections: layout.sections.map((s) => ({
      ...s,
      rows: s.rows.map((row) =>
        row.map((c) => {
          const ref = keys.get(c.ref)
          if (!ref) throw Error('Missing mobile reference ' + c.ref)
          return { ...c, ref }
        }),
      ),
    })),
  }
}

export function detach(layout: MobileLayout, refs: Set<string>) {
  for (const s of layout.sections)
    s.rows = s.rows
      .map((row) => row.filter((c) => !refs.has(c.ref)))
      .filter((row) => row.length)
}

export function autoLayout(d: Draft, id = ''): MobileLayout {
  const preset = suggestedLayout(
    d.items.map((i) => ({
      ref: i.key,
      note: i.kind === 'texts',
      chart: i.box.chart,
      legacy: !!i.box.mobile,
      filter: i.kind === 'filters' ? i.box.id : undefined,
      period: i.kind === 'period' || i.kind === 'datePicker' ? i.key : undefined,
    })),
    id,
  )
  if (preset) return preset
  const sections: MobileLayout['sections'] = []
  for (const kind of ['datePicker', 'filters', 'texts'] as const) {
    const rows = d.items
      .filter((i) => i.kind === kind || (kind === 'datePicker' && i.kind === 'period'))
      .map((i) => [{ ref: i.key }])
    if (rows.length)
      sections.push({
        title: kind === 'filters' ? '필터' : kind === 'texts' ? '대시보드 설명' : '',
        collapsed: kind !== 'datePicker',
        rows,
      })
  }
  const panels = d.items.filter((i) => i.kind === 'panels')
  const rows: MobileCell[][] = []
  let pair = false
  for (const r of mobileRows(
    panels.map((i) => i.box),
    (b) => d.charts[b.chart!].type,
  )) {
    if (r.hidden) continue
    const cell = { ref: panels[r.index].key, height: r.height }
    if (pair && r.card) rows.at(-1)!.push(cell)
    else rows.push([cell])
    pair = r.card && rows.at(-1)!.length === 1
  }
  sections.push({ title: '', rows })
  return { version: 1, gap: 10, sections }
}

export function moveCell(
  layout: MobileLayout,
  ref: string,
  section: number,
  index: number,
  join = false,
) {
  const target = layout.sections[section].rows
  const row = target[index]
  if (row?.some((c) => c.ref === ref) || (join && row?.length !== 1)) return
  const cell = layout.sections.flatMap((s) => s.rows.flat()).find((c) => c.ref === ref) ?? {
    ref,
  }
  detach(layout, new Set([ref]))
  const rows = layout.sections[section].rows
  const pos = row ? rows.findIndex((r) => r[0].ref === row[0].ref) : rows.length
  if (join) rows[pos].push(cell)
  else rows.splice(pos, 0, [cell])
}
