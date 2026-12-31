import type { Config, Definition, Selection } from '../types'

export type Step = { field: string; value: string }
export type PickValue = { chart: Definition; step: Step }

export function drillStarts(c: Definition): string[] {
  switch (c.type) {
    case 'line':
      return [c.series, c.x].filter(Boolean)
    case 'bar':
      return [c.x]
    case 'table':
      return c.rows
    case 'pivot':
      return [...c.rows, ...(c.columns?.length === 1 ? c.columns : [])]
    default:
      return []
  }
}

export function nextDimension(c: Definition, path: Step[]) {
  const route = c.drillPath
  if (!route || !path.length || !path.every((step, i) => route[i] === step.field)) return
  return route[path.length]
}

export function groups(config: Config, c: Definition, path: Step[]) {
  const fields = new Set<string>()
  for (const a of Object.values(config.charts)) {
    if (a.dataset !== c.dataset) continue
    const dims =
      a.type === 'line'
        ? [a.series, a.x]
        : a.type === 'bar'
          ? [a.x]
          : [...(a.rows || []), ...(a.columns || [])]
    for (const k of dims) if (k && !path.some((s) => s.field === k)) fields.add(k)
  }
  return [...fields]
}

export function linkedFilter(config: Config, c: Definition, step: Step, sel: Selection) {
  const ds = config.datasets[c.dataset]
  if (
    step.field === ds.dateField &&
    (step.value < sel.dateRange.start || step.value > sel.dateRange.end)
  )
    return
  return config.dashboard.filters.find(
    (f) =>
      f.field === step.field &&
      (!f.scope?.length || f.scope.includes(c.id)) &&
      (f.operator === 'in' || f.operator === 'eq'),
  )
}

export function applySelection(config: Config, sel: Selection, id: string, v: string[]) {
  const filters = { ...sel.filters, [id]: v }
  const list = config.dashboard.filters
  const i = list.findIndex((f) => f.id === id)
  if (list[i]?.scope?.length && !list[i].independent)
    for (const f of list.slice(i + 1)) if (f.scope?.length && !f.independent) filters[f.id] = []
  return { ...sel, filters }
}
