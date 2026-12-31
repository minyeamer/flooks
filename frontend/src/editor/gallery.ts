import { drillStarts } from '../utils/explore.ts'
import { cleanOptions } from '../utils/tableOptions.ts'
import { circular, graphProblem, normalized, type Graph } from '../utils/graph.ts'
import type { Dataset, Definition } from '../types'
import { fresh, type Draft } from './model.ts'

export const rules = {
  table: { axes: 1, multi: true, hint: '행 1개 이상 · 지표 1개 이상' },
  pivot: { axes: 2, multi: true, hint: '행과 열 각 1개 이상 · 지표 1개 이상' },
  scorecard: { axes: 0, multi: false, hint: '전체 집계 · 대표 지표 1개' },
  line: { axes: 1, multi: false, hint: '가로축 1개 · 시리즈 선택 · 숫자 지표 1개' },
  bar: { axes: 1, multi: true, hint: '가로축 1개 · 숫자 지표 1개 이상' },
}
export type Kind = keyof typeof rules
export const kinds = Object.keys(rules) as Kind[]
export type Mapping = {
  type: Kind
  graph?: Graph
  rows: string[]
  columns: string[]
  metrics: string[]
  preset?: 'standard' | 'totals' | 'previous' | 'bottom'
}
export type Restrictions = { compare?: boolean; sums?: string[] }

export function readFields(c: Definition): Mapping {
  const type = c.type as Kind
  const graph = c.graph ? { graph: c.graph } : {}
  if (type === 'line')
    return { ...graph, type, rows: [c.x], columns: c.series ? [c.series] : [], metrics: [c.y] }
  if (type === 'scorecard') return { type, rows: [], columns: [], metrics: [c.metric] }
  if (type === 'bar') return { ...graph, type, rows: [c.x], columns: [], metrics: c.metrics }
  return {
    type,
    rows: c.rows || [],
    columns: type === 'pivot' ? c.columns || [] : [],
    metrics: c.metrics || [],
  }
}

export function propose(type: Kind, c?: Definition): Mapping {
  const old = c && readFields(c)
  const dims = old ? [...old.rows, ...old.columns] : []
  const metrics = old?.metrics || []
  let rows = dims.length ? dims : ['']
  let columns: string[] = []
  if (type === 'scorecard') rows = []
  if (type === 'bar') rows = [dims.length === 1 ? dims[0] : '']
  if (type === 'line') {
    rows = [dims.length <= 2 ? dims[0] || '' : '']
    columns = [dims.length === 2 ? dims[1] : '']
  }
  if (type === 'pivot') {
    rows = dims.length > 1 ? dims.slice(0, -1) : rows
    columns = [dims.length > 1 ? dims.at(-1)! : '']
  }
  return {
    type,
    rows,
    columns,
    metrics: metrics.length && (rules[type].multi || metrics.length === 1) ? metrics : [''],
  }
}

export function allowedMetrics(
  type: Kind,
  d: Dataset,
  c?: Definition,
  limits: Restrictions = {},
) {
  return Object.keys(d.metrics || {}).filter((k) => {
    if (type === 'scorecard' && c?.filters?.length) return limits.sums?.includes(k)
    return (type !== 'line' && type !== 'bar') || d.metrics[k].format !== 'date'
  })
}

export function check(m: Mapping, d: Dataset, c?: Definition, limits: Restrictions = {}) {
  const { type, rows, columns, metrics } = m
  const rule = rules[type]
  let blocked = ''
  if (limits.compare && type !== 'table' && (type !== 'line' || c?.timeRange?.mode))
    blocked = '배치의 기간 비교를 먼저 해제하세요.'
  else if (Object.keys(d.dimensions).length < rule.axes)
    blocked = '측정기준이 ' + rule.axes + '개 필요합니다.'
  const allowed = allowedMetrics(type, d, c, limits)
  if (!blocked && !allowed.length)
    blocked =
      type === 'scorecard' && c?.filters?.length
        ? '고정 조건에는 SUM 지표가 필요합니다.'
        : '사용 가능한 지표가 없습니다.'
  if (blocked) return { blocked, problem: blocked }
  const dims = [...rows, ...(type === 'line' ? columns.filter(Boolean) : columns)]
  let problem = ''
  if (!rule.multi && metrics.length > 1) problem = '대표 지표 한 개를 선택하세요.'
  else if (type === 'pivot' && (!rows.length || !columns.length))
    problem = '행과 열을 모두 선택하세요.'
  else if (
    (type === 'line' || type === 'bar') &&
    (rows.length !== 1 || columns.length > (type === 'line' ? 1 : 0))
  )
    problem = '축에 연결한 필드 수를 확인하세요.'
  else if ((type === 'scorecard' && dims.length) || (type === 'table' && columns.length))
    problem = '측정기준 수를 확인하세요.'
  else if (dims.some((k) => !d.dimensions[k]) || dims.length < rule.axes)
    problem = '측정기준을 선택하세요.'
  else if (new Set(dims).size !== dims.length)
    problem = '같은 측정기준을 두 번 사용할 수 없습니다.'
  else if (limits.compare && type === 'line' && rows[0] !== d.dateField)
    problem = '기간 비교에는 기준 날짜를 가로축으로 선택하세요.'
  else if (!metrics.length || metrics.some((k) => !allowed.includes(k)))
    problem = '사용할 지표를 선택하세요.'
  else if (new Set(metrics).size !== metrics.length)
    problem = '같은 지표를 두 번 사용할 수 없습니다.'
  if (!problem) problem = graphProblem(m.graph, metrics, rows[0], d)
  return { blocked, problem }
}

// Build a fresh definition so that type-specific options cannot leak through a spread.
export function buildChart(m: Mapping, dataset: string, id: string, c?: Definition) {
  const { type, rows, columns, metrics } = m
  const keys = [...rows, ...columns, ...metrics]
  const next = { id, type, dataset } as Definition
  if (c) {
    for (const k of ['title', 'style', 'preset', 'filters', 'timeRange', 'decimals'] as const)
      if (k in c) Object.assign(next, { [k]: c[k] })
    if (c.columnStyles)
      next.columnStyles = Object.fromEntries(
        Object.entries(c.columnStyles).filter(([k]) => keys.includes(k)),
      )
  }
  if (type === 'scorecard') next.metric = metrics[0]
  else if (type === 'line') {
    next.x = rows[0]
    if (columns[0]) next.series = columns[0]
    next.y = metrics[0]
  } else {
    next.metrics = metrics
    if (type === 'bar') next.x = rows[0]
    else {
      next.rows = rows
      if (type === 'pivot') next.columns = columns
      if (m.preset === 'totals' || (!m.preset && (c?.showTotals || !c))) next.showTotals = true
    }
    if (
      c?.sort?.field &&
      (metrics.includes(c.sort.field) || (type === 'table' && rows.includes(c.sort.field)))
    )
      next.sort = c.sort
  }
  if (c?.tableOptions && (type === 'table' || type === 'pivot'))
    next.tableOptions = cleanOptions(next, c.tableOptions)
  if (type === 'bar' || type === 'line') {
    if (m.graph) next.graph = m.graph
    if (type === c?.type) {
      if (
        c.seriesColors &&
        circular(c.graph) === circular(m.graph) &&
        (type !== 'line' || c.series === next.series)
      )
        next.seriesColors = c.seriesColors
      if (c.targetLine && !circular(m.graph)) next.targetLine = c.targetLine
      if (c.topN) next.topN = c.topN
      if (type === 'line')
        Object.assign(next, {
          other: c.other,
          xFormat: c.xFormat,
          yFormat: c.yFormat,
          tooltipFormat: c.tooltipFormat,
          inset: c.inset,
        })
      if (normalized(m.graph) && c.denominator) next.denominator = c.denominator
    }
    if (m.preset === 'bottom') next.legend = { position: 'bottom' }
    else if (!m.preset && c?.legend) next.legend = c.legend
  }
  if (type === 'scorecard' && (m.preset === 'previous' || (!c && !m.preset)))
    next.comparison = 'previous_period'
  if (c?.drillPath && c.dataset === dataset && drillStarts(next).includes(c.drillPath[0]))
    next.drillPath = c.drillPath
  return next
}

export function excluded(c: Definition, next: Definition, d: Dataset) {
  const prev = readFields(c),
    after = readFields(next)
  const keep = [...after.rows, ...after.columns, ...after.metrics]
  const lost = [...prev.rows, ...prev.columns, ...prev.metrics]
    .filter((k) => !keep.includes(k))
    .map((k) => d.dimensions[k]?.label || d.metrics[k]?.label || k)
  const options: Partial<Record<keyof Definition, string>> = {
    drillPath: '상세 분석 경로',
    tableOptions: '조회 설정',
    sort: '정렬',
    topN: '상위 개수',
    other: '기타 합산',
    comparison: '기간 비교',
    comparisonMode: '비교 방식',
    pageSize: '페이지 크기',
    rowHeight: '행 높이',
    heatmap: '히트맵',
    seriesColors: '시리즈 색상',
    showTotals: '합계',
    targetLine: '목표선',
    legend: '범례',
    denominator: '비중 분모',
    format: '숫자 형식',
    xFormat: '가로축 형식',
    yFormat: '세로축 형식',
    tooltipFormat: '툴팁 형식',
    inset: '그래프 여백',
  }
  for (const k of Object.keys(options) as (keyof Definition)[])
    if (c[k] && !next[k]) lost.push(options[k]!)
  if (Object.keys(c.columnStyles || {}).some((k) => !keep.includes(k)))
    lost.push('제외한 필드의 서식')
  return lost
}

export function replaceChart(
  draft: Draft,
  key: string,
  next: Definition,
  copy: boolean,
  usage: Record<string, number>,
) {
  const old = next.id
  if (!copy) return { ...draft, charts: { ...draft.charts, [old]: next } }
  const id = fresh(next.type, { ...usage, ...draft.charts })
  const remains = draft.items.some((i) => i.key !== key && i.box.chart === old)
  const items = draft.items.map((i) => {
    if (i.key === key) return { ...i, box: { ...i.box, chart: id } }
    const scope = i.box.scope
    if (i.kind !== 'filters' || !scope?.includes(old)) return i
    return {
      ...i,
      box: {
        ...i.box,
        scope: remains ? [...scope, id] : scope.map((k) => (k === old ? id : k)),
      },
    }
  })
  return { ...draft, items, charts: { ...draft.charts, [id]: { ...next, id } } }
}
