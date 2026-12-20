import type { Config, Definition, Row } from '../types'

export type Cross = { source: string; fields: Record<string, string[]> }

export function cellPick(chart: Definition, fields: string[], row: Row): Cross | undefined {
  if (!fields.length || fields.some((k) => row[k] == null || row[k] === '')) return
  return {
    source: chart.id,
    fields: Object.fromEntries(fields.map((k) => [k, [String(row[k])]])),
  }
}

export function matches(active: Cross | undefined, pick: Cross) {
  return (
    !!active &&
    active.source === pick.source &&
    Object.keys(active.fields).length === Object.keys(pick.fields).length &&
    Object.entries(pick.fields).every(([k, [v]]) => active.fields[k]?.includes(v))
  )
}

// 단일 차원만 다중 선택한다. 복합 셀은 하나의 조건으로 교체한다.
export function toggleCross(state: Cross[], pick: Cross, add: boolean) {
  const current = state.find((x) => x.source === pick.source)
  const keys = Object.keys(pick.fields)
  const rest = state.filter(
    (x) =>
      x.source !== pick.source && (keys.length === 1 || Object.keys(x.fields).length === 1),
  )
  const field = keys[0]
  if (
    (add || matches(current, pick)) &&
    keys.length === 1 &&
    current &&
    Object.keys(current.fields).length === 1 &&
    current.fields[field]
  ) {
    const values = current.fields[field],
      value = pick.fields[field][0]
    const next = values.includes(value) ? values.filter((v) => v !== value) : [...values, value]
    return next.length ? [...rest, { source: pick.source, fields: { [field]: next } }] : rest
  }
  if (matches(current, pick)) return rest
  return [...rest, pick]
}

// 서버의 Config.accepts와 동일하게 모든 차원이 허용된 대상만 갱신한다.
export function accepts(config: Config, id: string, pick: Cross) {
  if (id === pick.source || config.charts[id].dataset !== config.charts[pick.source].dataset)
    return false
  return Object.keys(pick.fields).every((k) => {
    const filters = config.dashboard.filters.filter((f) => f.field === k)
    return (
      !filters.length ||
      filters.some(
        (f) => !f.scope?.length || (f.scope.includes(id) && f.scope.includes(pick.source)),
      )
    )
  })
}
