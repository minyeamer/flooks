import type { Box, Definition } from '../types'
import type { Draft, Item } from './model'

type Size = Pick<Box, 'width' | 'height'>
export type Guides = { x?: number; y?: number }
export const actions = {
  left: '왼쪽',
  center: '가로 중앙',
  right: '오른쪽',
  top: '위쪽',
  middle: '세로 중앙',
  bottom: '아래쪽',
  width: '너비 통일',
  height: '높이 통일',
  size: '크기 통일',
  horizontal: '가로 간격 균등',
  vertical: '세로 간격 균등',
}
export type Arrange = keyof typeof actions

export function expand(items: Item[], keys: string[]) {
  const groups = new Set(
    items.filter((i) => keys.includes(i.key) && i.box.group).map((i) => i.box.group),
  )
  return Array.from(
    new Set([...keys, ...items.filter((i) => i.box.group && groups.has(i.box.group)).map((i) => i.key)]),
  )
}
export function selectItems(items: Item[], previous: string[], key: string, shift: boolean) {
  if (!key) return []
  const keys = expand(items, [key])
  if (!shift) return keys
  return previous.includes(key)
    ? previous.filter((k) => !keys.includes(k))
    : Array.from(new Set([...previous, ...keys]))
}
export function within(items: Item[], area: Box) {
  return expand(
    items,
    items
      .filter(
        ({ box: b }) =>
          (b.x ?? 0) < area.x + area.width &&
          (b.y ?? 0) < area.y + area.height &&
          (b.x ?? 0) + b.width > area.x &&
          (b.y ?? 0) + b.height > area.y,
      )
      .map((i) => i.key),
  )
}
export function bounds(list: Item[]): Box {
  const boxes = list.map((i) => i.box)
  const x = Math.min(...boxes.map((b) => b.x ?? 0)),
    y = Math.min(...boxes.map((b) => b.y ?? 0))
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => (b.x ?? 0) + b.width)) - x,
    height: Math.max(...boxes.map((b) => (b.y ?? 0) + b.height)) - y,
  }
}
export function revise(draft: Draft, selected: Item[], change: (i: Item) => Partial<Item['box']>) {
  return {
    ...draft,
    items: draft.items.map((i) =>
      selected.includes(i) ? { ...i, box: { ...i.box, ...change(i) } } : i,
    ),
  }
}
// 전체 선택 영역의 가장자리와 중심을 기준으로 두 축의 이동량을 따로 보정한다.
export function translate(
  draft: Draft,
  list: Item[],
  dx: number,
  dy: number,
  canvas: Size,
  tolerance = 0,
) {
  const guides: Guides = {}
  if (!list.length || list.some((i) => i.box.locked)) return { next: draft, guides }
  const rect = bounds(list)
  function delta(axis: 'x' | 'y', distance: number) {
    const side = axis === 'x' ? 'width' : 'height'
    const start = rect[axis],
      end = start + rect[side]
    let result = Math.max(-start, Math.min(distance, canvas[side] - end))
    if (tolerance > 0) {
      const stops = [0, canvas[side] / 2, canvas[side]]
      for (const i of draft.items) {
        if (list.includes(i)) continue
        const v = i.box[axis] ?? 0
        stops.push(v, v + i.box[side] / 2, v + i.box[side])
      }
      let best = Infinity
      for (const point of [start, end, (start + end) / 2])
        for (const stop of stops) {
          const offset = Math.round(stop - point)
          const diff = Math.abs(offset - distance)
          if (diff <= tolerance && diff < best && start + offset >= 0 && end + offset <= canvas[side]) {
            result = offset
            best = diff
            guides[axis] = stop
          }
        }
    }
    return result
  }
  const x = delta('x', dx),
    y = delta('y', dy)
  const next =
    x || y ? revise(draft, list, (i) => ({ x: (i.box.x ?? 0) + x, y: (i.box.y ?? 0) + y })) : draft
  return { next, guides }
}

export function arrange(draft: Draft, list: Item[], mode: Arrange, canvas: Size) {
  if (list.length < 2 || list.some((i) => i.box.locked)) return draft
  const r = bounds(list)
  if (mode === 'horizontal' || mode === 'vertical') {
    if (list.length < 3) return draft
    const axis = mode === 'horizontal' ? 'x' : 'y',
      side = axis === 'x' ? 'width' : 'height'
    const order = [...list].sort((a, b) => (a.box[axis] ?? 0) - (b.box[axis] ?? 0))
    const gap = (r[side] - list.reduce((sum, i) => sum + i.box[side], 0)) / (list.length - 1)
    const positions = new Map<Item, number>()
    let pos = r[axis]
    for (const i of order) {
      positions.set(i, Math.round(pos))
      pos += i.box[side] + gap
    }
    return revise(draft, list, (i) => ({
      [axis]: Math.min(canvas[side] - i.box[side], Math.max(0, positions.get(i)!)),
    }))
  }
  return revise(draft, list, ({ box: b }) => {
    switch (mode) {
      case 'left':
        return { x: r.x }
      case 'right':
        return { x: r.x + r.width - b.width }
      case 'center':
        return { x: r.x + Math.round((r.width - b.width) / 2) }
      case 'top':
        return { y: r.y }
      case 'bottom':
        return { y: r.y + r.height - b.height }
      case 'middle':
        return { y: r.y + Math.round((r.height - b.height) / 2) }
      default: {
        const width = mode === 'height' ? b.width : list[0].box.width
        const height = mode === 'width' ? b.height : list[0].box.height
        return {
          width,
          height,
          x: Math.min(b.x ?? 0, canvas.width - width),
          y: Math.min(b.y ?? 0, canvas.height - height),
        }
      }
    }
  })
}

export function styleCards(draft: Draft, list: Item[], changes: Partial<Definition['style']>) {
  const charts = { ...draft.charts }
  for (const i of list) {
    const id = i.box.chart
    if (id && charts[id].type === 'scorecard' && !i.box.locked)
      charts[id] = { ...charts[id], style: { ...charts[id].style, ...changes } }
  }
  return { ...draft, charts }
}

export function removeSelected(draft: Draft, list: Item[]): Draft {
  if (list.some((i) => i.box.locked)) return draft
  const remaining = draft.items.filter((i) => !list.includes(i) || i.kind === 'datePicker')
  const ids = new Set(remaining.map((i) => i.box.chart))
  const first = draft.items.find((i) => i.box.chart)?.box.chart
  const items = remaining.map((i) => {
    if (i.kind !== 'filters') return i
    const scope = i.box.scope?.filter((id) => ids.has(id))
    if (i.box.scope?.length && !scope?.length)
      throw Error('삭제할 차트만 참조하는 필터의 적용 범위를 먼저 바꿔 주세요.')
    if (!i.box.dataset && first && !ids.has(first))
      return { ...i, box: { ...i.box, scope, dataset: draft.charts[first].dataset } }
    return scope?.length !== i.box.scope?.length ? { ...i, box: { ...i.box, scope } } : i
  })
  const deleted = new Set(list.filter(i=>i.kind==='period').map(i=>i.box.id!))
  if(!deleted.size)return {...draft,items}
  const dateRanges=draft.dateRanges?.filter(r=>!deleted.has(r.id))
  if(dateRanges?.some(r=>r.relativeTo&&deleted.has(r.relativeTo))||items.some(i=>deleted.has(i.box.rangeId!)||deleted.has(i.box.compareTo!)))
    throw Error('연결된 차트, 필터 또는 기간의 참조를 먼저 변경하세요.')
  return {...draft,items,dateRanges}
}
