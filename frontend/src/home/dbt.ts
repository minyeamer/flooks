import { groups, type Catalog, type Model } from './catalog.ts'
import type { Definition, Config } from '../types'

type Chart = Partial<Definition> & Pick<Definition, 'dataset' | 'id'>
type Dashboard = Pick<Config['dashboard'], 'id'> & {
  panels: { chart: string }[]
  filters?: { dataset?: string; field: string; scope?: string[] }[]
}

// Count only configured uses. A filter can apply to charts from another dataset.
export function fieldUsage(dataset: string, charts: Chart[], boards: Dashboard[]) {
  const byID = new Map(charts.map((c) => [c.id, c]))
  const placements = new Map<string, Set<string>>()
  for (const board of boards)
    for (const { chart } of board.panels) {
      if (!placements.has(chart)) placements.set(chart, new Set())
      placements.get(chart)!.add(board.id)
    }
  const uses = new Map<string, Map<string, Set<string>>>()
  function add(field: string, chart: string, board?: string) {
    if (!uses.has(field)) uses.set(field, new Map())
    const refs = uses.get(field)!
    if (!refs.has(chart)) refs.set(chart, new Set())
    if (board) refs.get(chart)!.add(board)
  }
  for (const c of charts) {
    if (c.dataset !== dataset) continue
    const fields = [
      c.metric,
      c.x,
      c.y,
      c.series,
      c.denominator,
      c.sort?.field,
      ...(c.metrics ?? []),
      ...(c.tableOptions?.optionalMetrics ?? []),
      ...(c.drillPath ?? []),
      ...(c.rows ?? []),
      ...(c.columns ?? []),
      ...(c.filters ?? []).map((f) => f.field),
    ]
    for (const field of fields)
      if (field) {
        add(field, c.id)
        for (const board of placements.get(c.id) ?? []) add(field, c.id, board)
      }
  }
  for (const b of boards)
    for (const f of b.filters ?? []) {
      if ((f.dataset || byID.get(b.panels[0]?.chart)?.dataset) === dataset)
        add(f.field, '', b.id)
      for (const p of b.panels)
        if (
          byID.get(p.chart)?.dataset === dataset &&
          (!f.scope?.length || f.scope.includes(p.chart))
        )
          add(f.field, p.chart, b.id)
    }
  return (field: string) =>
    [...(uses.get(field) ?? [])].map(([chart, ids]) => ({
      chart: chart || null,
      dashboards: [...ids].sort(),
    }))
}

function candidates(model: Model, name: string, description?: string) {
  const normalized = (s: string) => s.toLowerCase().replace(/[_ -]/g, '')
  return [...model.columns]
    .filter(
      ([key, value]) =>
        normalized(key) === normalized(name) || (!!description && description === value),
    )
    .map(([key]) => key)
}

export function planSync(doc: Catalog, model: Model | undefined, now = Date.now()) {
  const blocked: string[] = []
  const changes: { field: string; property: string; before: unknown; after: unknown }[] = []
  const fields: {
    id: string
    column: string
    link: 'mapped' | 'same-name' | 'model-only'
    status: 'matched' | 'missing' | 'unverified'
    candidates: string[]
  }[] = []
  const patch: Record<string, unknown> = {}
  if (!model || model.id !== doc.dbtModel) {
    blocked.push('연결된 모델을 찾을 수 없습니다.')
    model = undefined
  } else {
    const at = Date.parse(model.generatedAt)
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
        model.generatedAt,
      ) ||
      !Number.isFinite(at) ||
      at > now + 300000
    )
      blocked.push('생성 시각을 확인할 수 없습니다.')
    else if (now - at > 86400000 || at < Date.parse(doc.dbtGeneratedAt ?? ''))
      blocked.push('오래된 manifest입니다.')
    if (!model.columns.size) blocked.push('모델에 칼럼 정보가 없습니다.')
  }
  function change(
    target: Record<string, unknown>,
    field: string,
    key: string,
    before: unknown,
    after: unknown,
  ) {
    if (JSON.stringify(before) === JSON.stringify(after)) return
    changes.push({ field, property: key, before: before ?? null, after })
    target[key] = after
  }
  if (model) {
    if (model.description)
      change(patch, '', 'dbtDescription', doc.dbtDescription, model.description)
    change(
      patch,
      '',
      'dbtParents',
      [...(doc.dbtParents ?? [])].sort(),
      [...model.parents].sort(),
    )
  }
  for (const group of groups) {
    const edits: Record<string, unknown> = {}
    for (const [id, f] of Object.entries(doc[group] ?? {})) {
      const column = f.dbtColumn || id
      const status = !model?.columns.size
        ? 'unverified'
        : model.columns.has(column)
          ? 'matched'
          : 'missing'
      fields.push({
        id,
        column,
        link: f.dbtColumn ? 'mapped' : status === 'matched' ? 'same-name' : 'model-only',
        status,
        candidates:
          status === 'missing' && model ? candidates(model, column, f.dbtDescription) : [],
      })
      if (status !== 'matched' || !model) continue
      const props: Record<string, unknown> = {}
      change(props, id, 'dbtColumn', f.dbtColumn, column)
      const description = model.columns.get(column)
      if (description) change(props, id, 'dbtDescription', f.dbtDescription, description)
      const type = model.types.get(column)
      if (type) change(props, id, 'dbtType', f.dbtType, type)
      if (Object.keys(props).length) edits[id] = props
    }
    if (Object.keys(edits).length) patch[group] = edits
  }
  if (model && changes.length) patch.dbtGeneratedAt = model.generatedAt
  return { blocked, fields, changes, patch: blocked.length ? {} : patch }
}
