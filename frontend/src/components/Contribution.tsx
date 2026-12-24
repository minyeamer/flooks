import CsvExport from './CsvExport'
import { useState } from 'react'
import type { Row, Dataset, Definition } from '../types'
import { contribution } from '../utils/analysis'
import { joinRows } from '../utils/periodComparison'
import { format } from '../utils/format'

export function Contribution({
  c,
  d,
  sides,
  metrics,
}: {
  c: Definition
  d: Dataset
  sides: Row[][]
  metrics: string[]
}) {
  const [metric, select] = useState(metrics[0])
  const totals = sides.map((rows) => rows.find((row) => row._depth === 0))
  const result = contribution(
    joinRows(c.rows, sides[0], sides[1], metric, 0),
    metric,
    totals[0],
    totals[1],
  )
  if (!result || !totals.some((t) => t?.[metric] != null))
    return <p>전체 합계를 확인할 수 없습니다.</p>
  const { total, up, down, rest, unmatched } = result
  const max = Math.max(1, ...[...up, ...down].map((r) => Math.abs(r.delta)))
  const amount = (n: number) =>
    (n > 0 ? '+' : '') +
    format(n, d.metrics[metric].format, c.decimals, c.columnStyles?.[metric])
  const entries = [...up, ...down]
  return (
    <div className="contribution">
      <CsvExport
        headers={['항목', d.metrics[metric].label + ' 차이']}
        count={entries.length + 1}
        row={(i, f) => {
          const item = entries[i],
            value = item ? item.delta : rest
          return [
            item ? c.rows.map((k) => item.row[k] ?? '—').join(' / ') : '나머지',
            f ? amount(value) : value,
          ]
        }}
        total={(f) => ['전체 차이', f ? amount(total) : total]}
        note="증가·감소 상위 5개와 나머지"
      />
      <div className="analysisLine">
        <select
          aria-label="기여도 지표"
          value={metric}
          onChange={(e) => select(e.target.value)}
        >
          {metrics.map((k) => (
            <option key={k} value={k}>
              {d.metrics[k].label}
            </option>
          ))}
        </select>
        <b>전체 차이 {amount(total)}</b>
        <span>나머지 {amount(rest)}</span>
      </div>
      <div className="contributionGroups">
        {[up, down].map((items, i) => (
          <div key={i}>
            <strong>{i ? '감소' : '증가'} 상위 5개</strong>
            {!items.length && <p>해당 항목 없음</p>}
            {items.map(({ row, delta }, j) => {
              const title = c.rows.map((k) => row[k] ?? '—').join(' / ')
              return (
                <div className="contributionRow" key={j}>
                  <span title={title}>{title}</span>
                  <div>
                    <div
                      style={{
                        width: (Math.abs(delta) / max) * 100 + '%',
                        background: i ? '#346bcd' : '#d94c4c',
                      }}
                    />
                  </div>
                  <b>{amount(delta)}</b>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <small>
        {unmatched
          ? '세부 값과 합계가 일치하지 않아 차액을 나머지에 포함했습니다.'
          : '한 기간에만 있는 항목은 다른 기간의 금액을 0으로 계산합니다.'}
      </small>
    </div>
  )
}
