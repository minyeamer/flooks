import { useTableView } from './TableSettings'
import { ReportContext } from './MobileReport'
import CsvExport, { metricCell } from './CsvExport'
import { ColumnTable, ResetWidths, ResizeHandle } from './ColumnWidths'
import TableViewport from './TableViewport'
import { Cell } from './Cross'
import { useContext, useState } from 'react'
import { SortContext } from './Views'
import { nextOrder, flattenPivot, type PivotOrder, type Group } from '../utils/pivot'
import type { Props, Row } from '../types'
import { cellStyle, rowRule, heatWeight } from '../utils/chart'
import { format } from '../utils/format'

export default function PivotTable({ c, d, rows }: Props) {
  const viewer = useContext(SortContext)
  const report = useContext(ReportContext)
  const [order, updateOrder] = useState<PivotOrder | undefined>(() => report?.orders.get(c.id))
  function setOrder(next?: PivotOrder) {
    if (next) report?.orders.set(c.id, next)
    else report?.orders.delete(c.id)
    updateOrder(next)
  }
  const [fold, set] = useState<string[]>([])
  const { chart, tools } = useTableView(c, d, (next) => {
    if (!next || next.expandDepth !== c.tableOptions?.expandDepth) set([])
    if (
      !next ||
      JSON.stringify(next.levels) !== JSON.stringify(c.tableOptions?.levels) ||
      (order?.column &&
        !c.metrics.includes(order.field) &&
        !next.optionalMetrics?.includes(order.field))
    )
      setOrder()
  })
  c = chart
  function folded(path: Group['path']) {
    const depth = c.tableOptions?.expandDepth || c.rows.length
    return path.length >= depth !== fold.includes(JSON.stringify(path))
  }
  const dimension = (k: string, v: unknown) => format(v, 'text', null, c.columnStyles?.[k], '—')
  const tree = new Map<string, Group>(),
    names = new Map<string, string>(),
    max = new Map<string, number>()
  function group(path: (string | null)[]) {
    const key = JSON.stringify(path)
    if (!tree.has(key)) tree.set(key, { path, cells: new Map(), children: new Set() })
    return tree.get(key)!
  }
  for (const r of rows) {
    const path = c.rows
      .slice(0, Number(r._depth))
      .map((k) => (r[k] == null ? null : String(r[k])))
    if (Number(r._pivot_total) === 1) {
      group(path).total = r
      continue
    }
    const labels = c.columns.map((k) => (r[k] == null ? null : String(r[k]))),
      col = JSON.stringify(labels)
    names.set(col, labels.map((v, i) => dimension(c.columns[i], v)).join(' / '))
    group(path).cells.set(col, r)
    if (path.length) group(path.slice(0, -1)).children.add(JSON.stringify(path))
    if (path.length === c.rows.length)
      for (const k of c.metrics)
        max.set(col + k, Math.max(max.get(col + k) || 0, Math.abs(Number(r[k]))))
  }
  const root = group([]),
    sort = c.sort?.field || c.metrics[0],
    dir = c.sort?.direction === 'asc' ? 1 : -1
  const cols = [...names.keys()]
    .sort(
      (a, b) => dir * (Number(root.cells.get(a)?.[sort]) - Number(root.cells.get(b)?.[sort])),
    )
    .slice(0, c.topN || undefined)
  const active =
    order?.column && (!cols.includes(order.column) || !c.metrics.includes(order.field))
      ? undefined
      : order
  const { visible, subtotals } = flattenPivot(tree, root, c, folded, active)
  const subtotalLabel = (g: Group) =>
    g.path.map((v, i) => dimension(c.rows[i], v)).join(' / ') + ' 소계'
  const columns = [
    ...c.rows,
    ...cols.flatMap((col) => c.metrics.map((k) => JSON.stringify([col, k]))),
  ]

  function heading(k: string, column?: string) {
    const label = (column === undefined ? d.dimensions[k] : d.metrics[k]).label
    const title = column === undefined ? label : names.get(column) + ' · ' + label
    const direction =
      active?.field === k && active.column === column ? active.direction : undefined
    const index = c.rows.indexOf(k)
    return (
      <th
        key={JSON.stringify([column, k])}
        className={column === undefined ? '' : 'num'}
        style={cellStyle(c.columnStyles?.[k])}
        aria-sort={
          direction === 'desc' ? 'descending' : direction === 'asc' ? 'ascending' : undefined
        }
      >
        {viewer ? (
          <button
            type="button"
            className="pivotSort"
            aria-label={title + ' 정렬'}
            title={title + ' · 내림차순 → 오름차순 → 기본 순서'}
            onClick={() => setOrder(nextOrder(active, k, column))}
          >
            {label}
            <span aria-hidden>
              {direction === 'desc' ? ' ↓' : direction === 'asc' ? ' ↑' : ' ↕'}
            </span>
          </button>
        ) : (
          label
        )}
        <ResizeHandle
          label={title}
          extra={column === undefined && index < c.rows.length - 1 ? 20 : 0}
          values={function* () {
            for (const g of tree.values()) {
              if (column === undefined) {
                if (g.path.length === index + 1) yield dimension(k, g.path[index])
              } else if (g !== root) {
                const row = g.cells.get(column)
                yield format(
                  row ? row[k] : 0,
                  d.metrics[k].format,
                  c.decimals,
                  c.columnStyles?.[k],
                )
              }
            }
          }}
        />
      </th>
    )
  }
  function highlight(g: Group) {
    if (g !== root) {
      const rule = rowRule(
        c,
        c.rows.slice(0, g.path.length),
        Object.fromEntries(g.path.map((v, i) => [c.rows[i], v])),
      )
      if (rule) return rule
    }
    for (const col of cols) {
      const r = g.cells.get(col)
      if (!r) continue
      const rule = rowRule(c, c.metrics, r, g === root)
      if (rule) return rule
    }
  }
  function cells(g: Group, rule: ReturnType<typeof highlight>) {
    return cols.flatMap((col) =>
      c.metrics.map((k) => {
        const r = g.cells.get(col),
          val = r ? r[k] : d.metrics[k].format === 'percent' ? null : 0,
          color = c.heatmap?.[k],
          weight = heatWeight(val, max.get(col + k) || 0, c.columnStyles?.[k])
        const style = cellStyle(c.columnStyles?.[k], val, g === root || subtotals.has(g), rule)
        return (
          <td
            className="num"
            key={col + k}
            style={{
              ...style,
              background:
                style.background ??
                (color && g !== root
                  ? `color-mix(in srgb, ${color} calc(${weight} * var(--heat-strength, 100%)), var(--heat-base, white))`
                  : undefined),
            }}
          >
            {g !== root && r && val != null ? (
              <Cell
                chart={c}
                fields={[...c.rows.slice(0, g.path.length), ...c.columns]}
                row={r}
              >
                {format(val, d.metrics[k].format, c.decimals, c.columnStyles?.[k])}
              </Cell>
            ) : (
              !(g === root && c.columnStyles?.[k]?.hideTotal) &&
              format(val, d.metrics[k].format, c.decimals, c.columnStyles?.[k])
            )}
          </td>
        )
      }),
    )
  }
  const totalRule = c.showTotals ? highlight(root) : undefined
  function exportGroup(g: Group, f: boolean) {
    return [
      ...c.rows.map((k, i) =>
        subtotals.has(g)
          ? i
            ? ''
            : subtotalLabel(g)
          : g === root
            ? i
              ? ''
              : '총 합계'
            : f && i < g.path.length
              ? dimension(k, g.path[i])
              : g.path[i],
      ),
      ...cols.flatMap((col) =>
        c.metrics.map((k) => {
          if (g === root && c.columnStyles?.[k]?.hideTotal) return null
          const r = g.cells.get(col)
          return metricCell(
            r ? r[k] : d.metrics[k].format === 'percent' ? null : 0,
            f,
            d.metrics[k].format,
            c.decimals,
            c.columnStyles?.[k],
          )
        }),
      ),
    ]
  }
  const top = c.tableOptions?.totalPosition === 'top'
  const totals = c.showTotals && (
    <tfoot className={top ? 'topTotal' : undefined}>
      <tr>
        <td className="pivotCorner" style={cellStyle(undefined, 0, true, totalRule)}>
          총 합계
        </td>
        {c.rows.length > 1 && (
          <td colSpan={c.rows.length - 1} style={cellStyle(undefined, 0, true, totalRule)} />
        )}
        {cells(root, totalRule)}
      </tr>
    </tfoot>
  )
  return (
    <>
      <div className="strip">
        <CsvExport
          inline
          headers={[
            ...c.rows.map((k) => d.dimensions[k].label),
            ...cols.flatMap((col) =>
              c.metrics.map(
                (k) =>
                  (JSON.parse(col) as (string | null)[]).map((v) => v ?? '—').join(' / ') +
                  ' / ' +
                  d.metrics[k].label,
              ),
            ),
          ]}
          formattedHeaders={[
            ...c.rows.map((k) => d.dimensions[k].label),
            ...cols.flatMap((col) =>
              c.metrics.map((k) => names.get(col) + ' / ' + d.metrics[k].label),
            ),
          ]}
          count={visible.length}
          row={(i, f) => exportGroup(visible[i], f)}
          totalFirst={top}
          total={c.showTotals ? (f) => exportGroup(root, f) : undefined}
          note={
            '현재 펼침 상태와 정렬을 적용합니다.' +
            (c.topN ? ' 상위 ' + c.topN + '개 열만 포함합니다.' : '')
          }
        />
        {tools}
        <ResetWidths />
        {c.topN ? '상위 ' + c.topN + '개 · ' : ''}
        {[...c.columns, ...c.metrics]
          .map((k) => (d.dimensions[k] || d.metrics[k]).label)
          .join(' / ')}
      </div>
      <TableViewport variant="pivot">
        <ColumnTable columns={columns} aria-label={c.title}>
          <thead>
            <tr>
              <th className="pivotCorner" />
              {c.rows.length > 1 && <th colSpan={c.rows.length - 1} />}
              {cols.map((col) => (
                <th
                  className="num"
                  key={col}
                  colSpan={c.metrics.length}
                  style={cellStyle(
                    c.columnStyles?.[c.columns[0]],
                    root.cells.get(col)?.[c.columns[0]],
                  )}
                >
                  <Cell
                    chart={c}
                    fields={c.columns}
                    row={root.cells.get(col)!}
                    dimension={c.columns.length === 1 ? c.columns[0] : undefined}
                  >
                    {names.get(col)}
                  </Cell>
                </th>
              ))}
            </tr>
            <tr>
              {c.rows.map((k) => heading(k))}
              {cols.flatMap((col) => c.metrics.map((k) => heading(k, col)))}
            </tr>
          </thead>
          {top && totals}
          <tbody>
            {visible.map((g, i) => {
              const rule = highlight(g)
              if (subtotals.has(g))
                return (
                  <tr className="pivotSubtotal" key={'subtotal' + JSON.stringify(g.path)}>
                    <td colSpan={c.rows.length}>{subtotalLabel(g)}</td>
                    {cells(g, rule)}
                  </tr>
                )
              return (
                <tr key={JSON.stringify(g.path)}>
                  {c.rows.map((k, j) => {
                    const path = g.path.slice(0, j + 1),
                      key = JSON.stringify(path),
                      same =
                        i > 0 &&
                        !subtotals.has(visible[i - 1]) &&
                        JSON.stringify(visible[i - 1].path.slice(0, j + 1)) === key
                    return (
                      <td
                        style={cellStyle(c.columnStyles?.[k], g.path[j], false, rule)}
                        key={k}
                        title={g.path[j] ?? undefined}
                      >
                        {!same && j < g.path.length && (
                          <>
                            {j < c.rows.length - 1 && (
                              <button
                                aria-expanded={!folded(path)}
                                onClick={() =>
                                  set(
                                    fold.includes(key)
                                      ? fold.filter((x) => x !== key)
                                      : [...fold, key],
                                  )
                                }
                              >
                                {folded(path) ? '⊞' : '⊟'}
                              </button>
                            )}
                            {g.path[j] == null ? (
                              dimension(k, null)
                            ) : (
                              <Cell
                                chart={c}
                                fields={c.rows.slice(0, j + 1)}
                                row={Object.fromEntries(path.map((v, i) => [c.rows[i], v]))}
                                dimension={k}
                              >
                                {dimension(k, g.path[j])}
                              </Cell>
                            )}
                          </>
                        )}
                      </td>
                    )
                  })}
                  {cells(g, rule)}
                </tr>
              )
            })}
          </tbody>
          {!top && totals}
        </ColumnTable>
      </TableViewport>
    </>
  )
}
