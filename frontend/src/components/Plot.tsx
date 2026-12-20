import { useRef, useLayoutEffect } from 'react'
import { init, use, type EChartsCoreOption } from 'echarts/core'
import { LineChart, BarChart } from 'echarts/charts'
import { TooltipComponent, GridComponent, LegendComponent } from 'echarts/components'
import { RangeButton, bindBrush, type Axis } from './Brush'
import { SVGRenderer } from 'echarts/renderers'
use([LineChart, BarChart, TooltipComponent, GridComponent, LegendComponent, SVGRenderer])
export default function Plot({
  title,
  options,
  inset = 0,
  select,
  axis,
}: {
  axis?: Axis
  title: string
  options: EChartsCoreOption
  inset?: number
  select?: (index: number, series: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const shade = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const chart = init(ref.current!, undefined, { renderer: 'svg' })
    chart.setOption({
      animation: false,
      textStyle: { fontFamily: 'Pretendard Variable, sans-serif' },
      grid: { top: 52, left: 8, right: 14, bottom: 8, containLabel: true },
      ...options,
    })
    const brush = axis && shade.current ? bindBrush(chart, axis, shade.current) : undefined
    if (select)
      chart.on('click', (event) => {
        if (!brush?.blocked() && event.componentType === 'series')
          select(event.dataIndex, event.seriesName || '')
      })
    return () => {
      brush?.dispose()
      chart.dispose()
    }
  }, [options, select, axis])
  return (
    <>
      <div className="plotHeading" style={{ marginRight: inset }}>
        <h3>{title}</h3>
        {axis && <RangeButton axis={axis} title={title} />}
      </div>
      <div style={{ height: 'calc(100% - 25px)', position: 'relative' }}>
        <div
          ref={ref}
          className={axis ? 'brushSurface' : undefined}
          style={{ height: '100%' }}
        />
        <div className="brushShade" ref={shade} hidden>
          <span />
        </div>
      </div>
    </>
  )
}
