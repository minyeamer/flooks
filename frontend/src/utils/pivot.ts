import type { Row } from '../types'

export type Group = {
  path: (string | null)[]
  cells: Map<string, Row>
  children: Set<string>
}

export type PivotOrder = {
  field: string
  column?: string
  direction: 'asc' | 'desc'
}

export function nextOrder(
  current: PivotOrder | undefined,
  field: string,
  column?: string,
): PivotOrder | undefined {
  if (current?.field !== field || current.column !== column)
    return { field, column, direction: 'desc' }
  return current.direction === 'desc' ? { ...current, direction: 'asc' } : undefined
}

const collator = new Intl.Collator('ko', { numeric: true })
const empty = (value: unknown) => value == null || value === ''

// 기본 순서로 정렬한 형제 그룹 안에서만 재정렬한다. 동점은 기존 순서를 유지한다.
export function sortSiblings(
  groups: Group[],
  depth: number,
  dimensions: string[],
  order?: PivotOrder,
) {
  if (!order) return
  const { column, field, direction } = order
  if (column === undefined && dimensions[depth] !== field) return
  // 상위 그룹도 서버에서 계산한 해당 열의 소계를 사용한다.
  const value = (g: Group) =>
    column === undefined ? g.path[depth] : g.cells.get(column)?.[field]
  groups.sort((a, b) => {
    const x = value(a),
      y = value(b)
    if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y))
    const delta =
      column === undefined ? collator.compare(String(x), String(y)) : Number(x) - Number(y)
    return direction === 'desc' ? -delta : delta
  })
}
