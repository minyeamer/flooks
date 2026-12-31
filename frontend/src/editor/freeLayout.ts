import type { Box, Definition, MobileCell, MobileLayout } from '../types'
import type { Draft } from './model'
import { autoLayout, detach } from './layout.ts'

const formatKeys = [
  'seriesColors',
  'columnStyles',
  'heatmap',
  'rowHeight',
  'format',
  'decimals',
  'xFormat',
  'yFormat',
  'tooltipFormat',
  'targetLine',
  'legend',
  'preset',
] as const
export function cells(layout?: MobileLayout) {
  return layout?.sections.flatMap((s) => s.rows.flat()) ?? []
}
function frame({ x, y, width, height, locked, group, z }: Box): Box {
  return { x, y, width, height, locked, group, z }
}

// 행 배치에서 시작할 때만 좌표를 계산한다. 편집 전에는 저장 문서를 변경하지 않는다.
export function freeLayout(draft: Draft, id: string, background: string): MobileLayout {
  if (draft.mobileLayout?.canvas) return draft.mobileLayout
  const layout = structuredClone(draft.mobileLayout ?? autoLayout(draft, id))
  const items = new Map(draft.items.map((i) => [i.key, i]))
  const width = 390
  let y = 12
  for (const section of layout.sections) {
    for (const row of section.rows) {
      let x = 12,
        bottom = y
      const space = width - 24 - (row.length - 1) * layout.gap
      const first = Math.round(
        (space * (row[0].widthPercent ?? (row.length === 1 ? 100 : 50))) / 100,
      )
      for (const [n, cell] of row.entries()) {
        const i = items.get(cell.ref)!
        const type = i.box.chart && draft.charts[i.box.chart].type
        const height =
          cell.height ??
          i.box.mobile?.height ??
          (!type
            ? 44
            : type === 'scorecard'
              ? 104
              : ['table', 'pivot'].includes(type)
                ? 420
                : 288)
        const w =
          row.length === 1
            ? first
            : n
              ? space - Math.min(first, space - 1)
              : Math.min(first, space - 1)
        cell.frame = { x, y, width: w, height }
        x += w + layout.gap
        bottom = Math.max(bottom, y + height)
      }
      y = bottom + layout.gap
    }
  }
  layout.canvas = { width, height: Math.max(844, y + 120), background }
  return layout
}

export function project(source: Draft, layout: MobileLayout): Draft {
  const placed = new Map(cells(layout).map((c) => [c.ref, c]))
  const items = source.items.map((i) => {
    const cell = placed.get(i.key)
    if (!cell?.frame) return i
    return { ...i, box: { ...i.box, ...frame(cell.frame), ...cell.text } }
  })
  return { ...source, items, mobileLayout: layout }
}

export function projectCharts(source: Draft, layout: MobileLayout, keys: string[]) {
  const charts = { ...source.charts }
  for (const cell of cells(layout)) {
    if (!keys.includes(cell.ref)) continue
    const id = source.items.find((i) => i.key === cell.ref)?.box.chart
    if (!id) continue
    const chart = source.charts[id]
    charts[id] = {
      ...chart,
      ...cell.format,
      title: cell.chartTitle ?? chart.title,
      style: cell.style ? { ...chart.style, ...cell.style } : chart.style,
    }
  }
  return charts
}

function applyChart(
  cell: MobileCell,
  original: Definition,
  previous: Definition,
  next: Definition,
) {
  const shared = { ...next }
  for (const k of formatKeys) {
    if (next[k] !== previous[k]) cell.format = { ...cell.format, [k]: next[k] }
    if (k in original) Object.assign(shared, { [k]: original[k] })
    else delete shared[k]
  }
  if (previous.title !== next.title) cell.chartTitle = next.title || undefined
  if (previous.style !== next.style) cell.style = next.style
  for (const k of ['title', 'style'] as const) {
    if (k in original) Object.assign(shared, { [k]: original[k] })
    else delete shared[k]
  }
  return shared
}

export function storeFree(
  source: Draft,
  view: Draft,
  next: Draft,
  keys: string[],
  desktop: BoxSize,
): Draft {
  const layout = structuredClone(next.mobileLayout!)
  const original = new Map(source.items.map((i) => [i.key, i]))
  const prior = new Map(view.items.map((i) => [i.key, i]))
  const placed = new Map(cells(layout).map((c) => [c.ref, c]))
  const charts = { ...next.charts }
  const items = next.items.map((i) => {
    const old = original.get(i.key)
    let cell = placed.get(i.key)
    if (!old && !cell) {
      cell = { ref: i.key }
      if (!layout.sections.length) layout.sections.push({ title: '', rows: [] })
      layout.sections.at(-1)!.rows.push([cell])
    }
    if (!cell) return old ?? i
    const id = i.box.chart
    if (id && source.charts[id]) {
      if (keys.includes(i.key) && view.charts[id] !== next.charts[id])
        charts[id] = applyChart(cell, source.charts[id], view.charts[id], next.charts[id])
      else if (view.charts[id] === next.charts[id]) charts[id] = source.charts[id]
    }
    if (old && prior.get(i.key)?.box === i.box) return old
    cell.frame = frame(i.box)
    const box = { ...i.box }
    if (!old) {
      box.mobileOnly = true
      box.x = box.y = 0
      box.width = Math.min(box.width, desktop.width)
      box.height = Math.min(box.height, desktop.height)
    } else {
      for (const k of ['x', 'y', 'width', 'height', 'locked', 'group', 'z'] as const) {
        if (k in old.box) Object.assign(box, { [k]: old.box[k] })
        else delete box[k]
      }
      if (i.kind === 'texts') {
        cell.text = { text: i.box.text ?? '', size: i.box.size ?? 14, color: i.box.color ?? '' }
        Object.assign(box, { text: old.box.text, size: old.box.size, color: old.box.color })
      }
    }
    return { ...i, box }
  })
  for (const id of Object.keys(charts)) {
    if (view.charts[id] === next.charts[id]) charts[id] = source.charts[id]
  }
  detach(
    layout,
    new Set(source.items.filter((i) => !items.some((v) => v.key === i.key)).map((i) => i.key)),
  )
  return { ...next, charts, items, mobileLayout: layout }
}
type BoxSize = Pick<Box, 'width' | 'height'>
