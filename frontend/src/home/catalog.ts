import { noteKeys, type FieldNotes } from './datasetModel.ts'

export type Freshness = {
  field: string
  timezone: string
  expectedAt: string
  dayOffset: number
  graceMinutes: number
}
export type Catalog = {
  freshness?: Freshness
  description?: string
  origin?: string
  dbtModel?: string
  dbtGeneratedAt?: string
  dbtDescription?: string
  dbtParents?: string[]
  dateField: string
  dimensions: Record<string, FieldNotes & { label: string; type?: string; format?: string }>
  metrics: Catalog['dimensions']
}

export type Model = {
  id: string
  alias: string
  description: string
  parents: string[]
  generatedAt: string
  types: Map<string, string>
  columns: Map<string, string>
}
export const groups = ['dimensions', 'metrics'] as const
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

// manifest에는 SQL과 환경 정보도 포함되므로 문서에 필요한 항목만 선택한다.
export function readModels(raw: string): Model[] {
  const manifest = JSON.parse(raw)
  const result: Model[] = []
  for (const [id, node] of Object.entries<any>({ ...manifest?.nodes, ...manifest?.sources })) {
    if (!/^(model|source|seed|snapshot)\./.test(id) || node?.unique_id !== id) continue
    const columns = new Map<string, string>()
    const types = new Map<string, string>()
    for (const [name, col] of Object.entries<any>(node.columns ?? {})) {
      if (!name.trim() || !col || typeof col !== 'object' || Array.isArray(col)) continue
      columns.set(name, text(col.description))
      if (text(col?.data_type)) types.set(name, text(col.data_type).toUpperCase())
    }
    result.push({
      id,
      generatedAt: text(manifest.metadata?.generated_at),
      types,
      alias: text(node.alias) || text(node.identifier) || text(node.name),
      description: text(node.description),
      columns,
      parents: Array.isArray(node.depends_on?.nodes)
        ? node.depends_on.nodes.filter(
            (p: unknown) => typeof p === 'string' && /^(model|source|seed|snapshot)\./.test(p),
          )
        : [],
    })
  }
  if (!result.length) throw Error('No dbt models or sources found in manifest.json.')
  return result.sort((a, b) => a.id.localeCompare(b.id))
}

export function connect(doc: Catalog, model?: Model) {
  const next = {
    ...doc,
    dbtModel: model?.id,
    dbtGeneratedAt:
      model && Number.isFinite(Date.parse(model.generatedAt)) ? model.generatedAt : undefined,
    dbtParents: model?.parents,
    dbtDescription:
      model?.description ||
      (model && doc.dbtModel === model.id ? doc.dbtDescription : undefined),
  }
  for (const kind of groups) {
    next[kind] = Object.fromEntries(
      Object.entries(doc[kind] ?? {}).map(([id, field]) => {
        const name = (doc.dbtModel === model?.id && field.dbtColumn) || id
        if (model && doc.dbtModel === model.id && !model.columns.has(name)) return [id, field]
        return [
          id,
          {
            ...field,
            dbtColumn: model?.columns.has(name) ? name : undefined,
            dbtType:
              model?.types.get(name) ||
              (model && doc.dbtModel === model.id ? field.dbtType : undefined),
            dbtDescription:
              model?.columns.get(name) ||
              (model && doc.dbtModel === model.id ? field.dbtDescription : undefined),
          },
        ]
      }),
    )
  }
  return next
}

export function notesPatch(doc: Catalog) {
  const patch: Record<string, unknown> = {
    freshness: doc.freshness || null,
    description: doc.description?.trim() || null,
    origin: doc.origin?.trim() || null,
    dbtModel: doc.dbtModel || null,
    dbtGeneratedAt: doc.dbtGeneratedAt || null,
    dbtParents: doc.dbtParents?.length ? doc.dbtParents : null,
    dbtDescription: doc.dbtDescription || null,
  }
  for (const kind of groups) {
    const entries = Object.entries(doc[kind] ?? {})
    if (entries.length)
      patch[kind] = Object.fromEntries(
        entries.map(([id, f]) => [
          id,
          {
            ...(kind === 'metrics' &&
              Object.fromEntries(noteKeys.map((k) => [k, f[k]?.trim() || null]))),
            description: f.description?.trim() || null,
            origin: f.origin?.trim() || null,
            dbtColumn: f.dbtColumn || null,
            dbtType: f.dbtType || null,
            dbtDescription: f.dbtDescription || null,
          },
        ]),
      )
  }
  return patch
}
