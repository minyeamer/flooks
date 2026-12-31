import { drillStarts } from '../utils/explore.ts'
import { cleanOptions } from '../utils/tableOptions.ts'
import type { Dataset, Definition, Field } from '../types'
import {
  allowedMetrics,
  check,
  readFields,
  rules,
  type Mapping,
  type Restrictions,
} from './gallery.ts'

export type Slot = 'rows' | 'columns' | 'metrics'
export type Source = { id: string; slot?: Slot; index?: number }
export type Target = { slot: Slot | 'remove'; index?: number; replace?: boolean }

export function slots({ type }: Mapping) {
  const groups: { slot: Slot; label: string; multi: boolean }[] = []
  if (type !== 'scorecard')
    groups.push({
      slot: 'rows',
      label: type === 'line' || type === 'bar' ? '가로축' : '행',
      multi: type === 'table' || type === 'pivot',
    })
  if (type === 'pivot' || type === 'line')
    groups.push({
      slot: 'columns',
      label: type === 'line' ? '시리즈' : '열',
      multi: type === 'pivot',
    })
  groups.push({
    slot: 'metrics',
    label: type === 'scorecard' ? '대표 지표' : '측정항목',
    multi: rules[type].multi,
  })
  return groups
}

export function describe(field: Field, metric: boolean) {
  const kind =
    field.type ||
    field.dbtType ||
    (field.format === 'date' ? 'date' : metric ? 'number' : 'string')
  return [
    metric ? '지표' : '차원',
    kind,
    metric && (field.aggregation || field.aggregationNote || '집계 정보 없음'),
    field.description || field.dbtDescription,
  ]
    .filter(Boolean)
    .join(' · ')
}

// The insertion index refers to the gap in the original list, before removing the source.
export function editFields(
  m: Mapping,
  source: Source,
  target: Target,
  d: Dataset,
  c?: Definition,
  limits: Restrictions = {},
  draft = false,
) {
  const { slot: from, index, id } = source
  const to = target.slot
  const next = { ...m, rows: [...m.rows], columns: [...m.columns], metrics: [...m.metrics] }
  if (from && (index === undefined || m[from][index] !== id))
    throw Error('필드가 변경되었습니다. 다시 선택하세요.')
  if (from) next[from].splice(index!, 1)
  if (to === 'remove') {
    if (!from) throw Error('차트에 배치한 필드만 제거할 수 있습니다.')
  } else {
    const group = slots(m).find((g) => g.slot === to)
    if (!group) throw Error('사용할 수 없는 영역입니다.')
    if (to === 'metrics') {
      if (!d.metrics[id]) throw Error('측정항목에는 지표를 놓으세요.')
      if (!allowedMetrics(m.type, d, c, limits).includes(id))
        throw Error('이 차트에서 사용할 수 없는 지표입니다.')
    } else if (!d.dimensions[id]) throw Error('측정기준에는 차원 필드를 놓으세요.')
    const list = next[to]
    if (!group.multi) {
      if (from && from !== to && list[0]) next[from] = [list[0]]
      next[to] = [id]
    } else if (target.replace) {
      list[target.index!] = id
    } else {
      let at = target.index ?? m[to].length
      if (from === to && index! < at) at--
      if (list[at] === '') list[at] = id
      else if (list.at(-1) === '' && at === list.length) list[list.length - 1] = id
      else list.splice(at, 0, id)
    }
  }
  for (const { slot, label } of slots(m)) {
    if (!next[slot].length && !(slot === 'columns' && m.type === 'line')) {
      if (!draft)
        throw Error(label + '에는 필드가 하나 이상 필요합니다. 다른 필드로 교체하세요.')
      next[slot] = ['']
    }
  }
  const keys = [...next.rows, ...next.columns, ...next.metrics].filter(Boolean)
  if (new Set(keys).size !== keys.length) throw Error('이미 사용 중인 필드입니다.')
  if (!draft) {
    const { problem } = check(next, d, c, limits)
    if (problem) throw Error(problem)
  }
  return next
}

export function applyFields(c: Definition, m: Mapping) {
  const old = readFields(c)
  const active = new Set([...m.rows, ...m.columns, ...m.metrics])
  const removed = [...old.rows, ...old.columns, ...old.metrics].filter((k) => !active.has(k))
  const next = { ...c }
  if (c.type === 'scorecard') next.metric = m.metrics[0]
  else if (c.type === 'line') {
    next.x = m.rows[0]
    next.y = m.metrics[0]
    next.series = m.columns[0] || ''
  } else {
    next.metrics = m.metrics
    if (c.type === 'bar') next.x = m.rows[0]
    else next.rows = m.rows
    if (c.type === 'pivot') next.columns = m.columns
  }
  if (c.tableOptions) next.tableOptions = cleanOptions(next, c.tableOptions)
  const effects: string[] = []
  if (c.drillPath && !drillStarts(next).includes(c.drillPath[0])) {
    delete next.drillPath
    effects.push('상세 분석 경로')
  }
  if (c.sort?.field && removed.includes(c.sort.field)) {
    next.sort = { field: '', direction: '' }
    effects.push('정렬 기준')
  }
  for (const key of ['columnStyles', 'heatmap'] as const) {
    const styles = c[key]
    if (!styles || !removed.some((k) => k in styles)) continue
    Object.assign(next, {
      [key]: Object.fromEntries(Object.entries(styles).filter(([k]) => !removed.includes(k))),
    })
    effects.push(key === 'heatmap' ? '히트맵' : '필드 서식')
  }
  if (c.seriesColors && c.type === 'bar' && removed.some((k) => k in c.seriesColors!)) {
    next.seriesColors = Object.fromEntries(
      Object.entries(c.seriesColors).filter(([k]) => !removed.includes(k)),
    )
    effects.push('지표 색상')
  }
  if (c.type === 'line' && c.seriesColors && (c.series || '') !== next.series) {
    delete next.seriesColors
    effects.push('시리즈 색상')
  }
  return { next, effects }
}
