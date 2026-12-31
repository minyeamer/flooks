import { DimensionColors } from './DimensionColors'
import { dimensionPalette, targetBounds } from '../utils/plotStyle'
import { seriesPalette } from '../utils/chart'
import { graphData } from '../utils/graph'
import CsvExport from './CsvExport'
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
  const cross = useContext(CrossContext)
  const selected = cross?.active.find((s) => s.source === c.id)?.fields[c.x]
  const palette = useContext(DimensionColors)
  const bottom = c.legend?.position === 'bottom'
  const { data, fields, values, warning, display, horizontal, pie, pct, axes, second } =
    graphData(c, d, rows)
  const combo = c.graph === 'combo'
  const labels = data.map((r) => String(r[c.x] ?? '데이터 없음'))
  const pieTotal = pie ? values[0].reduce<number>((sum, n) => sum + (n ?? 0), 0) : 0
  const category = {
    type: 'category',
    data: labels,
    inverse: horizontal,
    axisLabel: {
      formatter: (v: string) => format(v, 'text', null, c.columnStyles?.[c.x]),
      rotate: horizontal ? 0 : 32,
      hideOverlap: true,
      fontSize: 11,
      width: 80,
      overflow: 'truncate',
    },
  }
  const numeric = (index: number) => ({
    type: 'value',
    max: pct ? 1 : undefined,
    min: pct ? 0 : undefined,
    ...(!pct && index === 0 ? targetBounds(c.targetLine) : {}),
    splitNumber: 4,
    splitLine: { show: index === 0 },
    axisLabel: {
      fontSize: 11,
      hideOverlap: true,
      formatter: (n: number) => display(n, fields[index], true),
    },
  })
  if (warning)
    return (
      <div role="status" style={{ padding: 12, fontSize: 13, lineHeight: 1.6 }}>
        <strong>{c.title}</strong>
        <p>{warning}</p>그룹 막대 또는 표로 변경해 원래 값을 확인하세요.
      </div>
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
          ...values.map((v, j) => (f && v[i] != null ? display(v[i], fields[j]) : v[i])),
        ]}
        note={c.topN ? '상위 ' + c.topN + '개 항목' : undefined}
      />
      <Plot
        axis={
          !horizontal &&
          !pie &&
          brush &&
          data.length > 1 &&
          data.every((r) => r[c.x] != null && r[c.x] !== '')
            ? { labels: data.map((r) => String(r[c.x])), apply: (v) => brush.apply(c.id, v) }
            : undefined
        }
        position={c.legend?.position}
        target={pie ? undefined : c.targetLine}
        percent={pct}
        horizontal={horizontal}
        title={c.title}
        touchSelect={cross?.drill}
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
          color: pie ? dimensionPalette(c, palette, labels) : seriesPalette(c, fields),
          legend: {
            type: 'scroll',
            left: 8,
            right: 8,
            [bottom ? 'bottom' : 'top']: 4,
            itemWidth: 14,
            itemHeight: 9,
            textStyle: { fontSize: 11, width: 92, overflow: 'truncate' },
          },
          tooltip: { trigger: pie ? 'item' : 'axis', confine: true, renderMode: 'richText' },
          ...(pie
            ? {
                series: [
                  {
                    name: d.metrics[fields[0]].label,
                    type: 'pie',
                    radius: [c.graph === 'donut' ? '47%' : 0, '84%'],
                    top: bottom ? 0 : 34,
                    bottom: bottom ? 34 : 0,
                    label: { show: false },
                    tooltip: {
                      valueFormatter: (v: number) =>
                        display(v, fields[0]) + ' (' + format(v / pieTotal, 'percent', 1) + ')',
                    },
                    data: labels.map((name, i) => ({
                      name,
                      value: values[0][i],
                      itemStyle: { opacity: selected && !selected.includes(name) ? 0.25 : 1 },
                    })),
                  },
                ],
              }
            : {
                grid: {
                  top: bottom ? 10 : 40,
                  left: 8,
                  right: 14,
                  bottom: bottom ? 40 : 10,
                  containLabel: true,
                },
                xAxis: horizontal ? numeric(0) : category,
                yAxis: horizontal
                  ? category
                  : second > 0
                    ? [numeric(0), numeric(second)]
                    : numeric(0),
                series: fields.map((k, i) => {
                  const line = c.graph === 'trend' || (combo && i === 1)
                  return {
                    name: d.metrics[k]?.label || '차액',
                    type: line ? 'line' : 'bar',
                    yAxisIndex: axes[i],
                    showSymbol: line && data.length <= 30,
                    symbolSize: 5,
                    tooltip: { valueFormatter: (v: number) => display(v, k) },
                    stack:
                      pct || c.graph === 'stacked' || c.graph === 'horizontalStacked'
                        ? 'total'
                        : undefined,
                    data:
                      selected || (!line && fields.length === 1 && palette[c.x])
                        ? values[i].map((value, j) => ({
                            value,
                            itemStyle: {
                              color:
                                fields.length === 1 && !line
                                  ? palette[c.x]?.[labels[j]]
                                  : undefined,
                              opacity: !selected || selected.includes(labels[j]) ? 1 : 0.25,
                            },
                          }))
                        : values[i],
                    itemStyle: line ? undefined : { borderColor: '#fff', borderWidth: 0.6 },
                  }
                }),
              }),
        }}
      />
    </>
  )
}
