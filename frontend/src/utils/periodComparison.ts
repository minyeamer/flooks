import type { Row } from '../types'

export function joinRows(
  fields: string[],
  a: Row[],
  b: Row[],
  metric: string,
  limit: number,
  ascending = false,
) {
  const pairs = new Map<string, { left?: Row; right?: Row }>()
  for (const [i, rows] of [a, b].entries())
    for (const r of rows) {
      if (r._depth === 0) continue
      const key = JSON.stringify(fields.map((k) => r[k]))
      const pair = pairs.get(key) ?? {}
      if (i === 0) pair.left = r
      else pair.right = r
      pairs.set(key, pair)
    }
  // 양쪽에 동일한 순위를 적용하고 한쪽에만 있는 차원도 포함한다.
  const score = (r?: Row) => Number(r?.[metric] ?? 0)
  return [...pairs.values()]
    .sort(
      (x, y) =>
        (score(y.left) + score(y.right) - score(x.left) - score(x.right)) *
        (ascending ? -1 : 1),
    )
    .slice(0, limit || undefined)
}
export function differences(
  a: Row[string] | undefined,
  b: Row[string] | undefined,
  percent = false,
) {
  if (a == null || b == null) return {}
  const delta = Number(a) - Number(b)
  return { delta, rate: percent ? delta : Number(b) === 0 ? undefined : delta / Number(b) }
}
