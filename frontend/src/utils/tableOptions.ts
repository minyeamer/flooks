import type { Definition, TableOptions } from '../types'

// Settings follow field IDs through edits. Drop references to removed dimensions and metrics.
export function cleanOptions(
  c: Definition,
  t: TableOptions,
  sortable?: string[],
): TableOptions {
  const optionalMetrics = (t.optionalMetrics || []).filter((k) => !c.metrics.includes(k))
  const next: TableOptions = { optionalMetrics, totalPosition: t.totalPosition }
  if (c.type === 'pivot') {
    next.expandDepth = Math.min(t.expandDepth || 0, c.rows.length)
    next.subtotals = t.subtotals
    next.levels = {}
    for (const [id, level] of Object.entries(t.levels || {})) {
      if (!c.rows.includes(id)) continue
      const valid =
        level.field &&
        [id, ...c.metrics, ...(sortable ?? optionalMetrics)].includes(level.field)
      next.levels[id] = valid ? level : { limit: level.limit }
    }
  }
  return next
}

export function viewerChart(c: Definition, selection?: TableOptions) {
  if (!selection) return c
  const allowed = c.tableOptions?.optionalMetrics || []
  const options = cleanOptions(
    c,
    {
      ...selection,
      optionalMetrics: allowed.filter((k) => selection.optionalMetrics?.includes(k)),
    },
    allowed,
  )
  return { ...c, metrics: [...c.metrics, ...options.optionalMetrics!], tableOptions: options }
}
