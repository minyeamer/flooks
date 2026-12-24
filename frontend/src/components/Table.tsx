import CsvExport, { metricCell } from './CsvExport'
import { ColumnTable, ResetWidths, ResizeHandle } from './ColumnWidths'
import TableViewport from './TableViewport'
import { SortContext } from './Views'
import { Cell, CrossContext } from './Cross'
import { cellPick } from '../utils/cross'
import { useContext, useState } from 'react'
import type { Props } from '../types'
import { cellStyle } from '../utils/chart'
import { format } from '../utils/format'
export default function Table({ c, d, rows }: Props) {
  const control = useContext(CrossContext)
  const [page, go] = useState(0),
    [local, setLocal] = useState(c.sort)
  const shared = useContext(SortContext)
  const sort = shared?.sorts[c.id] ?? local
  const set = (next: typeof sort) => (shared ? shared.set(c.id, next) : setLocal(next))
  const fields = [...c.rows, ...c.metrics]
  const total = rows.find((r) => r._depth === 0),
    n = c.pageSize || 50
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
                      for (const r of all)
                        yield r[k] == null
                          ? ''
                          : d.metrics[k]
                            ? format(r[k], d.metrics[k].format, c.decimals)
                            : r[k]
                    }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {all.slice(page * n, (page + 1) * n).map((r, i) => (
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
                    style={cellStyle(c.columnStyles?.[k], r[k])}
                    key={k}
                    className={d.metrics[k] ? 'num' : ''}
                    title={String(r[k] ?? '')}
                  >
                    {r[k] == null ? (
                      ''
                    ) : d.metrics[k] ? (
                      <Cell chart={c} fields={c.rows} row={r}>
                        {format(r[k], d.metrics[k].format, c.decimals)}
                      </Cell>
                    ) : (
                      <Cell chart={c} fields={[k]} dimension={k} row={r}>
                        {r[k]}
                      </Cell>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {total && c.showTotals && (
            <tfoot>
              <tr>
                <td colSpan={c.rows.length} style={{ textAlign: 'right' }}>
                  총 합계
                </td>
                {c.metrics.map((k) => (
                  <td className="num" style={cellStyle(c.columnStyles?.[k])} key={k}>
                    {!c.columnStyles?.[k]?.hideTotal &&
                      format(total[k], d.metrics[k].format, c.decimals)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </ColumnTable>
      </TableViewport>
      <footer>
        <CsvExport
          inline
          headers={fields.map((k) => (d.metrics[k] || d.dimensions[k]).label)}
          count={all.length}
          page={{ start: page * n, size: n }}
          row={(i, f) =>
            fields.map((k) =>
              d.metrics[k]
                ? metricCell(all[i][k], f, d.metrics[k].format, c.decimals)
                : all[i][k],
            )
          }
          total={
            total && c.showTotals
              ? (f) => [
                  ...c.rows.map((_, i) => (i ? '' : '총 합계')),
                  ...c.metrics.map((k) =>
                    c.columnStyles?.[k]?.hideTotal
                      ? null
                      : metricCell(total[k], f, d.metrics[k].format, c.decimals),
                  ),
                ]
              : undefined
          }
        />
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
