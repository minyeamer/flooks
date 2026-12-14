import { useState } from 'react'
import type { Props } from '../types'
import { cellStyle } from '../utils/chart'
import { format } from '../utils/format'
export default function Table({ c, d, rows }: Props) {
  const [page, go] = useState(0),
    [sort, set] = useState(c.sort)
  const fields = [...c.rows, ...c.metrics]
  const total = rows.find((r) => r._depth === 0),
    n = c.pageSize || 50
  const all = rows
    .filter((r) => r._depth !== 0)
    .sort(
      (a, b) =>
        (d.metrics[sort.field]
          ? Number(a[sort.field]) - Number(b[sort.field])
          : String(a[sort.field]).localeCompare(String(b[sort.field]), 'ko', {
              numeric: true,
            })) * (sort.direction === 'desc' ? -1 : 1),
    )
  return (
    <>
      <div className="scroll" style={{ height: 'calc(100% - 32px)' }}>
        <table aria-label={c.title}>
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
                    {k === sort.field ? (sort.direction === 'desc' ? ' ↓' : ' ↑') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {all.slice(page * n, (page + 1) * n).map((r, i) => (
              <tr key={i}>
                {fields.map((k) => (
                  <td
                    style={cellStyle(c.columnStyles?.[k], r[k])}
                    key={k}
                    className={d.metrics[k] ? 'num' : ''}
                    title={String(r[k])}
                  >
                    {d.metrics[k] ? format(r[k], d.metrics[k].format) : String(r[k] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {total && c.showTotals && (
            <tfoot>
              <tr>
                <td colSpan={c.rows.length}>총 합계</td>
                {c.metrics.map((k) => (
                  <td className="num" style={cellStyle(c.columnStyles?.[k])} key={k}>
                    {!c.columnStyles?.[k]?.hideTotal && format(total[k], d.metrics[k].format)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <footer>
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
