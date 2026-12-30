import type { Definition, Row } from '../types'

export type Group = {
  path: (string | null)[]
  total?: Row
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

export function flattenPivot(
  tree: Map<string, Group>,
  root: Group,
  c: Definition,
  folded: (path: Group['path']) => boolean,
  order?: PivotOrder,
) {
  const visible: Group[] = []
  const subtotals = new Set<Group>()
  const settings = c.tableOptions
  const place = settings?.subtotals
  function visit(g: Group) {
    const depth = g.path.length
    if (depth && (!g.children.size || folded(g.path))) {
      visible.push(g)
      return
    }
    const id = c.rows[depth]
    const level = settings?.levels?.[id]
    const field = level?.field || c.sort?.field || c.metrics[0]
    const direction = level?.field ? level.direction : c.sort?.direction
    const children = [...g.children].map((key) => tree.get(key)!)
    const value = (child: Group) => (field === id ? child.path[depth] : child.total?.[field])
    children.sort((a, b) => {
      const x = value(a),
        y = value(b)
      if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y))
      const delta =
        field === id ? collator.compare(String(x), String(y)) : Number(x) - Number(y)
      return (
        (direction === 'asc' ? delta : -delta) ||
        collator.compare(String(a.path[depth]), String(b.path[depth]))
      )
    })
    sortSiblings(children, depth, c.rows, order)
    if (depth && place) subtotals.add(g)
    if (depth && place === 'top') visible.push(g)
    children.slice(0, level?.limit || undefined).forEach(visit)
    if (depth && place === 'bottom') visible.push(g)
  }
  visit(root)
  return { visible, subtotals }
}
