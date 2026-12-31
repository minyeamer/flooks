import { DimensionColors } from './DimensionColors'
import { targetBounds } from '../utils/plotStyle'
import { useTableView } from './TableSettings'
import { CellContext, mobileAppearance } from './mobileAppearance'
import { seriesColor, cellStyle, rowRule } from '../utils/chart'
import CsvExport, { metricCell } from './CsvExport'
import { ColumnTable, ResetWidths, ResizeHandle } from './ColumnWidths'
import TableViewport from './TableViewport'
import { useState, useContext } from 'react'
import { Contribution } from './Contribution'
import { lazy, Suspense } from 'react'
import type { Dataset, Definition, Result, Row } from '../types'
import { format } from '../utils/format'
import { shift, type Dates } from '../utils/date'
import { joinRows, differences } from '../utils/periodComparison'
const Plot = lazy(() => import('./Plot'))

type Props = {
  additive?: string[]
  c: Definition
  d: Dataset
  a?: Result
  b?: Result
  labels: string[]
  dates: Dates[]
}
export default function PeriodComparison({ c, d, a, b, labels, dates, additive }: Props) {
  const colors = useContext(DimensionColors)
  const cell = useContext(CellContext)
  c = mobileAppearance(c, cell)
  const [detail, show] = useState<{ metric: string; row?: Row }>()
  const { chart, tools } = useTableView(c, d, () => show(undefined))
  c = chart
  if (a?.error || b?.error) return <div className="error">{a?.error || b?.error}</div>
  if (!a || !b) return <div className="loading">조회 중…</div>
  const sides = [a.rows || [], b.rows || []]
  if (c.type === 'line') {
    const days = dates.map(({ start, end }) =>
      Array.from({ length: 1 + (Date.parse(end) - Date.parse(start)) / 86400000 }, (_, i) =>
        shift(start, i),
      ),
    )
    const axis = Array.from(
      { length: Math.max(...days.map((x) => x.length)) },
      (_, i) => i + 1 + '일차',
    )
    const series = c.series ? [...new Set(sides.flat().map((r) => String(r[c.series])))] : ['']
    if (!sides.some((rows) => rows.length)) return <div className="loading">데이터 없음</div>
    const sums = new Map<string, number>()
    for (const row of sides.flat()) {
      const key = String(row[c.series])
      sums.set(key, (sums.get(key) ?? 0) + Number(row[c.y]))
    }
    const keys = series
      .sort((a, b) => sums.get(b)! - sums.get(a)!)
      .slice(0, c.topN || undefined)
    const lines = keys.flatMap((key) =>
      sides.map((rows, i) => {
        const values = new Map(
          rows
            .filter((r) => !c.series || String(r[c.series]) === key)
            .map((r) => [r[c.x], r[c.y]]),
        )
        return {
          type: 'line',
          itemStyle: { color: colors[c.series]?.[key] || seriesColor(c, key || labels[i]) },
          name: labels[i] + (series.length > 1 ? ' · ' + key : ''),
          data: axis.map((_, n) => values.get(days[i][n]) ?? null),
          symbolSize: 6,
          lineStyle: { width: 3, type: i ? 'dashed' : 'solid' },
        }
      }),
    )
    return (
      <Suspense fallback={null}>
        <CsvExport
          headers={[
            '일차',
            ...labels.map((v) => v + ' 날짜'),
            ...lines.map((line) => line.name + ' / ' + d.metrics[c.y].label),
          ]}
          count={axis.length}
          row={(i, f) => [
            axis[i],
            ...days.map((side) =>
              f && side[i] ? format(side[i], 'text', null, c.columnStyles?.[c.x]) : side[i],
            ),
            ...lines.map((line) =>
              metricCell(line.data[i], f, c.tooltipFormat, c.decimals, c.columnStyles?.[c.y]),
            ),
          ]}
          note={c.topN ? '상위 ' + c.topN + '개 시리즈' : undefined}
        />
        <Plot
          position={c.legend?.position}
          target={c.targetLine}
          title={c.title}
          options={{
            color: ['#355bd2', '#e88934', '#27a190', '#9368d1'],
            legend: { type: 'scroll', top: 6 },
            tooltip: {
              trigger: 'axis',
              confine: true,
              renderMode: 'richText',
              formatter: (
                points: {
                  seriesIndex: number
                  dataIndex: number
                  seriesName: string
                  value: unknown
                }[],
              ) =>
                points
                  .map(
                    (v) =>
                      v.seriesName +
                      '   ' +
                      format(
                        days[v.seriesIndex % 2][v.dataIndex],
                        'text',
                        null,
                        c.columnStyles?.[c.x],
                        '—',
                      ) +
                      '   ' +
                      format(v.value, c.tooltipFormat, c.decimals, c.columnStyles?.[c.y]),
                  )
                  .join('\n'),
            },
            xAxis: { type: 'category', data: axis, boundaryGap: false },
            yAxis: {
              type: 'value',
              ...targetBounds(c.targetLine),
              axisLabel: {
                formatter: (v: number) =>
                  format(v, c.yFormat || 'compact_ko', c.decimals, c.columnStyles?.[c.y]),
              },
            },
            series: lines,
          }}
        />
      </Suspense>
    )
  }
  const pairs = joinRows(
    c.rows,
    sides[0],
    sides[1],
    c.metrics.includes(c.sort?.field) ? c.sort.field : c.metrics[0],
    c.topN,
    c.sort?.direction === 'asc',
  )
  const columns = [
    ...c.rows.map((key) => ({ key, label: d.dimensions[key].label, numeric: false })),
    ...c.metrics.flatMap((k) =>
      [...labels, '차이', ...(d.metrics[k].format === 'percent' ? [] : ['증감률'])].map(
        (label, i) => ({
          key: JSON.stringify([k, i]),
          label: d.metrics[k].label + ' · ' + label,
          numeric: true,
        }),
      ),
    ),
  ]
  const empty = sides.map((rows) => !rows.some((r) => r._depth !== 0))
  function comparisonValues(k: string, left?: Row, right?: Row) {
    const kind = d.metrics[k].format,
      points = kind === 'percent'
    const zero = additive?.includes(k) ? 0 : undefined
    const { delta, rate } = differences(
      !left || empty[0] ? zero : left[k],
      !right || empty[1] ? zero : right[k],
      points,
    )
    return [left?.[k], right?.[k], delta, ...(points ? [] : [rate])].map((value, i) => ({
      value,
      display: format(
        value,
        i === 3 ? 'percent' : kind,
        c.decimals,
        i === 3 || (points && i === 2)
          ? { ...c.columnStyles?.[k], format: i === 3 ? 'percent' : 'points' }
          : c.columnStyles?.[k],
        '—',
      ),
    }))
  }
  function exportRow(f: boolean, left?: Row, right?: Row, total = false) {
    return [
      ...c.rows.map((k, i) =>
        total
          ? i
            ? ''
            : '전체 합계'
          : f
            ? format((left ?? right)?.[k], 'text', null, c.columnStyles?.[k], '—')
            : (left ?? right)?.[k],
      ),
      ...c.metrics.flatMap((k) =>
        comparisonValues(k, left, right).map((v) => (f ? v.display : v.value)),
      ),
    ]
  }
  function row(left?: Row, right?: Row, total = false) {
    const highlight =
      rowRule(c, [...c.rows, ...c.metrics], left ?? right ?? {}, total) ??
      rowRule(c, c.metrics, right ?? {}, total)
    return (
      <>
        {total ? (
          <td style={cellStyle(undefined, 0, true, highlight)} colSpan={c.rows.length}>
            전체 합계
          </td>
        ) : (
          c.rows.map((k) => (
            <td
              key={k}
              style={cellStyle(c.columnStyles?.[k], (left ?? right)?.[k], false, highlight)}
            >
              {format((left ?? right)?.[k], 'text', null, c.columnStyles?.[k], '—')}
            </td>
          ))
        )}
        {c.metrics.map((k) => {
          return comparisonValues(k, left, right).map(({ value: v, display }, i) => (
            <td
              key={k + i}
              className="num"
              style={{
                color:
                  i >= 2 && v
                    ? Number(v) > 0
                      ? 'var(--increase, #c73738)'
                      : 'var(--decrease, #2865c4)'
                    : undefined,
                ...cellStyle(c.columnStyles?.[k], v, total, highlight),
              }}
            >
              {i === 2 && v != null && additive?.includes(k) ? (
                <button
                  className="deltaLink"
                  title={d.metrics[k].label + ' 증감 기여도'}
                  onClick={() => show({ metric: k, row: total ? undefined : (left ?? right) })}
                >
                  {display}
                </button>
              ) : (
                display
              )}
            </td>
          ))
        })}
      </>
    )
  }
  const top = c.tableOptions?.totalPosition === 'top'
  const totals = c.showTotals && (
    <tfoot className={top ? 'topTotal' : undefined}>
      <tr>
        {row(
          sides[0].find((r) => r._depth === 0),
          sides[1].find((r) => r._depth === 0),
          true,
        )}
      </tr>
    </tfoot>
  )
  return (
    <div className="periodComparison">
      {cell?.chartTitle && <h3>{cell.chartTitle}</h3>}
      {!additive?.length && (
        <>
          {tools}
          <ResetWidths />
        </>
      )}
      {!!additive?.length && (
        <div className="contributionTools">
          <button aria-pressed={!detail} onClick={() => show(undefined)}>
            기간 비교
          </button>
          <button aria-pressed={!!detail} onClick={() => show({ metric: additive[0] })}>
            증감 기여도
          </button>
          {!detail && (
            <>
              {tools}
              <ResetWidths />
            </>
          )}
          <small>{labels.join(' − ')}</small>
        </div>
      )}
      {detail && additive?.length ? (
        <Contribution
          c={c}
          d={d}
          sides={sides}
          metrics={additive}
          labels={labels}
          initial={detail}
        />
      ) : (
        <>
          <CsvExport
            headers={columns.map((col) => col.label)}
            count={pairs.length}
            row={(i, f) => exportRow(f, pairs[i].left, pairs[i].right)}
            totalFirst={top}
            total={
              c.showTotals
                ? (f) =>
                    exportRow(
                      f,
                      sides[0].find((r) => r._depth === 0),
                      sides[1].find((r) => r._depth === 0),
                      true,
                    )
                : undefined
            }
            note={c.topN ? '상위 ' + c.topN + '개 항목' : undefined}
          />
          <TableViewport variant="comparison">
            <ColumnTable columns={columns.map((col) => col.key)} aria-label={c.title}>
              <thead>
                <tr>
                  {columns.map(({ key, label, numeric }) => (
                    <th key={key} className={numeric ? 'num' : ''}>
                      {label}
                      <ResizeHandle label={label} />
                    </th>
                  ))}
                </tr>
              </thead>
              {top && totals}
              <tbody>
                {pairs.map(({ left, right }, i) => (
                  <tr key={i}>{row(left, right)}</tr>
                ))}
              </tbody>
              {!top && totals}
            </ColumnTable>
          </TableViewport>
        </>
      )}
    </div>
  )
}
