import { numberValue } from '../utils/graph'
import { DimensionColors } from './DimensionColors'
import { dimensionPalette, targetBounds } from '../utils/plotStyle'
import CsvExport, { metricCell } from './CsvExport'
import { useContext } from 'react'
import { ExploreContext } from './Explore'
import type { Props } from '../types'
import { format } from '../utils/format'
import { shift } from '../utils/date'
import Plot from './Plot'
import { BrushContext } from './Brush'
import { CrossContext } from './Cross'
export default function LineChart({ c, d, rows, end }: Props) {
  const sums = new Map<string, number>(),
    series = new Map<string, Map<string, number>>()
  const dates = [...new Set(rows.map((r) => String(r[c.x])))].sort()
  for (const r of rows) {
    const key = c.series ? String(r[c.series]) : d.metrics[c.y].label
    sums.set(key, (sums.get(key) || 0) + Number(r[c.y]))
  }
  const keys = [...sums.keys()]
    .sort((a, b) => sums.get(b)! - sums.get(a)! || a.localeCompare(b))
    .slice(0, c.topN || undefined)
  for (const key of keys) series.set(key, new Map())
  for (const r of rows) {
    const name = c.series ? String(r[c.series]) : d.metrics[c.y].label,
      day = String(r[c.x])
    if (!keys.includes(name) && !c.other) continue
    const key = keys.includes(name) ? name : '기타'
    if (!series.has(key)) series.set(key, new Map())
    const values = series.get(key)!
    const amount = numberValue(r[c.y])
    if (amount !== null) values.set(day, (values.get(day) || 0) + amount)
  }
  const brush = useContext(BrushContext)
  const pick = useContext(ExploreContext)
  const cross = useContext(CrossContext)
  const selected = cross?.active.find((s) => s.source === c.id)?.fields[c.series]
  const palette = useContext(DimensionColors)
  const bottom = c.legend?.position === 'bottom'
  const dayLabel = (s: string) =>
    format(s, c.xFormat === 'MM/DD' ? 'md' : 'text', null, c.columnStyles?.[c.x])
  const days =
    c.timeRange?.days && /^\d{4}-/.test(dates[0])
      ? Array.from({ length: c.timeRange.days }, (_, i) =>
          shift(end || dates.at(-1)!, 1 - c.timeRange.days + i),
        )
      : dates
  return (
    <>
      <CsvExport
        inset={c.inset}
        headers={[
          d.dimensions[c.x]?.label || c.x,
          ...[...series.keys()].map((name) =>
            c.series ? name + ' / ' + d.metrics[c.y].label : name,
          ),
        ]}
        count={days.length}
        row={(i, f) => [
          f ? dayLabel(days[i]) : days[i],
          ...[...series.values()].map((v) =>
            metricCell(v.get(days[i]), f, c.tooltipFormat, c.decimals, c.columnStyles?.[c.y]),
          ),
        ]}
        note={c.topN ? '상위 ' + c.topN + '개 시리즈' + (c.other ? ' 및 기타' : '') : undefined}
      />
      <Plot
        axis={
          brush?.dates &&
          c.x === d.dateField &&
          days.length > 1 &&
          days.every((v) => /^\d{4}-\d\d-\d\d$/.test(v))
            ? {
                labels: days,
                selected: brush.interval?.source === c.id ? brush.interval : undefined,
                apply: (v) => brush.apply(c.id, v),
              }
            : undefined
        }
        position={c.legend?.position}
        target={c.targetLine}
        title={c.title}
        touchSelect={cross?.drill}
        select={
          pick
            ? (index, name) => {
                if (cross?.drill && (c.drillPath?.[0] === c.x || !c.series)) {
                  if (days[index]) pick({ chart: c, step: { field: c.x, value: days[index] } })
                  return
                }
                if (
                  name &&
                  keys.includes(name) &&
                  !(name === '기타' && c.other && sums.size > keys.length) &&
                  rows.some((r) => r[c.series] != null && String(r[c.series]) === name)
                )
                  pick({ chart: c, step: { field: c.series, value: name } })
              }
            : undefined
        }
        inset={c.inset}
        options={{
          color: dimensionPalette(c, palette, [...series.keys()]),
          grid: {
            top: bottom ? 6 : c.inset ? 54 : 46,
            bottom: bottom ? 54 : 6,
            left: 6,
            right: 18,
            containLabel: true,
          },
          legend: {
            type: 'plain',
            orient: 'horizontal',
            left: 0,
            width: c.inset ? 246 : 450,
            itemGap: 6,
            [bottom ? 'bottom' : 'top']: 0,
            itemWidth: 13,
            itemHeight: 3,
            icon: 'roundRect',
            textStyle: { width: c.inset ? 53 : 62, overflow: 'truncate', fontSize: 11 },
            tooltip: { show: true },
          },
          tooltip: {
            trigger: 'axis',
            confine: true,
            renderMode: 'richText',
            valueFormatter: (v: number) =>
              format(v, c.tooltipFormat, c.decimals, c.columnStyles?.[c.y]),
          },
          xAxis: {
            type: 'category',
            data: days,
            boundaryGap: false,
            axisLabel: {
              fontSize: 11,
              formatter: dayLabel,
            },
          },
          yAxis: {
            type: 'value',
            ...targetBounds(c.targetLine),
            splitNumber: 4,
            axisLabel: {
              formatter: (n: number) => format(n, c.yFormat, c.decimals, c.columnStyles?.[c.y]),
            },
          },
          series: [...series].map(([name, v]) => ({
            name,
            type: 'line',
            areaStyle: c.graph === 'area' ? { opacity: 0.23 } : undefined,
            // A single observation has no connecting segment. Keep its point visible.
            showSymbol:
              (cross?.drill && (c.drillPath?.[0] === c.x || !c.series)) ||
              days.filter((day) => v.has(day)).length === 1,
            symbolSize: 6,
            lineStyle: {
              width: selected?.includes(name) ? 3 : 1.7,
              opacity: !selected || selected.includes(name) ? 1 : 0.25,
            },
            data: days.map((day) => v.get(day) ?? null),
          })),
        }}
      />
    </>
  )
}
