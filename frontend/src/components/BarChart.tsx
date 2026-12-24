import { seriesColor } from '../utils/chart'
import CsvExport, { metricCell } from './CsvExport'
import { useContext } from 'react'
import { ExploreContext } from './Explore'
import type { Props } from '../types'
import { format } from '../utils/format'
import Plot from './Plot'
import { BrushContext } from './Brush'
import { CrossContext } from './Cross'
export default function BarChart({ c, d, rows }: Props) {
  const brush = useContext(BrushContext)
  const pick = useContext(ExploreContext)
  const selected = useContext(CrossContext)?.active.find((s) => s.source === c.id)?.fields[c.x]
  const bottom = c.legend.position === 'bottom'
  const key = c.sort.field || c.metrics[0]
  const data = rows
    .slice()
    .sort((a, b) => (Number(b[key]) - Number(a[key])) * (c.sort.direction === 'asc' ? -1 : 1))
    .slice(0, c.topN || undefined)
  const pct = !!c.denominator
  const diff = data.map(
    (r) => Number(r[c.denominator]) - c.metrics.reduce((s, k) => s + Number(r[k]), 0),
  )
  const fields =
    pct && diff.some((x) => Math.abs(x) > 0.001) ? [...c.metrics, '_residual'] : c.metrics
  const values = fields.map((k) =>
    data.map((r, i) => {
      const n = k === '_residual' ? diff[i] : Number(r[k])
      return pct ? (Number(r[c.denominator]) ? n / Number(r[c.denominator]) : null) : n
    }),
  )
  return (
    <>
      <CsvExport
        headers={[
          d.dimensions[c.x]?.label || c.x,
          ...fields.map((k) => d.metrics[k]?.label || '차액'),
        ]}
        count={data.length}
        row={(i, f) => [
          f ? format(data[i][c.x], 'text', null, c.columnStyles?.[c.x]) : data[i][c.x],
          ...values.map((v, j) =>
            metricCell(
              v[i],
              f,
              pct ? 'percent' : 'number',
              c.decimals,
              c.columnStyles?.[fields[j]],
            ),
          ),
        ]}
        note={c.topN ? '상위 ' + c.topN + '개 항목' : undefined}
      />
      <Plot
        axis={
          brush && data.length > 1 && data.every((r) => r[c.x] != null && r[c.x] !== '')
            ? { labels: data.map((r) => String(r[c.x])), apply: (v) => brush.apply(c.id, v) }
            : undefined
        }
        title={c.title}
        select={
          pick
            ? (i) => {
                const value = data[i]?.[c.x]
                if (value != null && value !== '')
                  pick({ chart: c, step: { field: c.x, value: String(value) } })
              }
            : undefined
        }
        options={{
          color: fields.map((k) => seriesColor(c, k)),
          ...(bottom && {
            grid: { top: 10, left: 8, right: 14, bottom: 54, containLabel: true },
          }),
          legend: {
            left: 8,
            [bottom ? 'bottom' : 'top']: 2,
            itemWidth: 15,
            itemHeight: 10,
            textStyle: { fontSize: 11 },
          },
          tooltip: {
            trigger: 'axis',
            confine: true,
            renderMode: 'richText',
          },
          xAxis: {
            type: 'category',
            data: data.map((r) => r[c.x]),
            axisLabel: {
              formatter: (v: string) => format(v, 'text', null, c.columnStyles?.[c.x]),
              rotate: 32,
              interval: 0,
              fontSize: 11,
              width: 80,
              overflow: 'truncate',
            },
          },
          yAxis: {
            type: 'value',
            max: pct ? ({ max }: { max: number }) => Math.max(1, max) : undefined,
            splitNumber: 4,
            axisLabel: {
              formatter: (n: number) =>
                format(n, pct ? 'percent' : 'compact_ko', 0, c.columnStyles?.[fields[0]]),
            },
          },
          series: fields.map((k, i) => ({
            name: d.metrics[k]?.label || '차액',
            type: 'bar',
            tooltip: {
              valueFormatter: (v: number) =>
                format(v, pct ? 'percent' : 'number', c.decimals, c.columnStyles?.[k]),
            },
            stack: pct ? 'total' : undefined,
            data: selected
              ? values[i].map((value, j) => ({
                  value,
                  itemStyle: { opacity: selected.includes(String(data[j][c.x])) ? 1 : 0.25 },
                }))
              : values[i],
            itemStyle: { borderColor: '#fff', borderWidth: 0.6 },
          })),
        }}
      />
    </>
  )
}
