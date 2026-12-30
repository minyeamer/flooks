import { useTableView } from './TableSettings'
import CsvExport from './CsvExport'
import { ColumnTable, ResetWidths, ResizeHandle } from './ColumnWidths'
import TableViewport from './TableViewport'
import { SortContext } from './Views'
import { Cell, CrossContext } from './Cross'
import { cellPick } from '../utils/cross'
import { useContext, useState } from 'react'
import type { Props } from '../types'
import { cellStyle, rowRule } from '../utils/chart'
import { format } from '../utils/format'
export default function Table({ c, d, rows }: Props) {
  const control = useContext(CrossContext)
  const [page, go] = useState(0),
    [local, setLocal] = useState(c.sort)
  const { chart, tools } = useTableView(c, d, (next) => {
    go(0)
    if (
      !next ||
      (c.tableOptions?.optionalMetrics?.includes(current.field) &&
        !next.optionalMetrics?.includes(current.field))
    )
      set(c.sort)
  })
  c = chart
  const shared = useContext(SortContext)
  const current = shared?.sorts[c.id] ?? local ?? { field: '', direction: 'desc' }
  const sort =
    current?.field && !c.rows.includes(current.field) && !c.metrics.includes(current.field)
      ? c.sort
      : current
  const set = (next: typeof sort) => (shared ? shared.set(c.id, next) : setLocal(next))
  const fields = [...c.rows, ...c.metrics]
  const show = (k: string, value: unknown) =>
    format(
      value,
      d.metrics[k] ? d.metrics[k].format : 'text',
      c.decimals,
      c.columnStyles?.[k],
      '',
    )
  const total = rows.find((r) => r._depth === 0),
    n = c.pageSize || 50
  const totalRule = total && c.showTotals ? rowRule(c, c.metrics, total, true) : undefined
  const collator = new Intl.Collator('ko', { numeric: true })
  const numeric = d.metrics[sort.field] && d.metrics[sort.field].format !== 'date'
  const all = rows
    .filter((r) => r._depth !== 0)
    .sort(
      (a, b) =>
        (numeric
          ? Number(a[sort.field]) - Number(b[sort.field])
          : collator.compare(String(a[sort.field] ?? ''), String(b[sort.field] ?? ''))) *
        (sort.direction === 'desc' ? -1 : 1),
    )
  const top = c.tableOptions?.totalPosition === 'top'
  const totals = total && c.showTotals && (
    <tfoot className={top ? 'topTotal' : undefined}>
      <tr>
        <td
          colSpan={c.rows.length}
          style={{ ...cellStyle(undefined, 0, true, totalRule), textAlign: 'right' }}
        >
          총 합계
        </td>
        {c.metrics.map((k) => (
          <td
            className="num"
            style={cellStyle(c.columnStyles?.[k], total[k], true, totalRule)}
            key={k}
          >
            {!c.columnStyles?.[k]?.hideTotal && show(k, total[k])}
          </td>
        ))}
      </tr>
    </tfoot>
  )
  return (
    <>
      <TableViewport variant="regular">
        <ColumnTable
          columns={fields}
          defaults={fields.map((k) => c.columnStyles?.[k]?.width)}
          aria-label={c.title}
          className={c.rowHeight ? 'ruledTable' : undefined}
        >
          <thead>
            <tr>
              {fields.map((k) => (
                <th
                  style={cellStyle(c.columnStyles?.[k])}
                  key={k}
                  className={d.metrics[k] ? 'num' : ''}
                >
                  <button
                    onClick={() => {
                      go(0)
                      set({
                        field: k,
                        direction:
                          k === sort.field && sort.direction === 'desc' ? 'asc' : 'desc',
                      })
                    }}
                  >
                    {(d.metrics[k] || d.dimensions[k]).label}
                    {k === sort.field && (
                      <span className="sortArrow">
                        {sort.direction === 'desc' ? ' ↓' : ' ↑'}
                      </span>
                    )}
                  </button>
                  <ResizeHandle
                    label={(d.metrics[k] || d.dimensions[k]).label}
                    values={function* () {
                      for (const r of all) yield show(k, r[k])
                    }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          {top && totals}
          <tbody>
            {all.slice(page * n, (page + 1) * n).map((r, i) => {
              const highlight = rowRule(c, fields, r)
              return (
                <tr
                  key={i}
                  onClick={(e) => {
                    if (
                      !control ||
                      control.drill ||
                      !(e.target instanceof HTMLTableCellElement) ||
                      !window.getSelection()?.isCollapsed
                    )
                      return
                    const pick = cellPick(c, c.rows, r)
                    if (pick) control.choose(pick, false)
                  }}
                  style={{ height: c.rowHeight || undefined }}
                >
                  {fields.map((k) => (
                    <td
                      style={cellStyle(c.columnStyles?.[k], r[k], false, highlight)}
                      key={k}
                      className={d.metrics[k] ? 'num' : ''}
                      title={String(r[k] ?? '')}
                    >
                      {r[k] == null ? (
                        show(k, r[k])
                      ) : d.metrics[k] ? (
                        <Cell chart={c} fields={c.rows} row={r}>
                          {show(k, r[k])}
                        </Cell>
                      ) : (
                        <Cell chart={c} fields={[k]} dimension={k} row={r}>
                          {show(k, r[k])}
                        </Cell>
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
          {!top && totals}
        </ColumnTable>
      </TableViewport>
      <footer>
        <CsvExport
          inline
          headers={fields.map((k) => (d.metrics[k] || d.dimensions[k]).label)}
          count={all.length}
          page={{ start: page * n, size: n }}
          row={(i, f) => fields.map((k) => (f ? show(k, all[i][k]) : all[i][k]))}
          totalFirst={top}
          total={
            total && c.showTotals
              ? (f) => [
                  ...c.rows.map((_, i) => (i ? '' : '총 합계')),
                  ...c.metrics.map((k) =>
                    c.columnStyles?.[k]?.hideTotal ? null : f ? show(k, total[k]) : total[k],
                  ),
                ]
              : undefined
          }
        />
        {tools}
        <ResetWidths />
        {all.length ? page * n + 1 : 0} – {Math.min(all.length, (page + 1) * n)} / {all.length}
        <button disabled={!page} onClick={() => go(page - 1)}>
          ‹
        </button>
        <button disabled={(page + 1) * n >= all.length} onClick={() => go(page + 1)}>
          ›
        </button>
      </footer>
    </>
  )
}
