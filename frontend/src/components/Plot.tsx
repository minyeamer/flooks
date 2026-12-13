import { useEffect, useRef } from 'react'
import { init, use, type EChartsCoreOption } from 'echarts/core'
import { LineChart, BarChart } from 'echarts/charts'
import { TooltipComponent, GridComponent, LegendComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
use([LineChart, BarChart, TooltipComponent, GridComponent, LegendComponent, SVGRenderer])
export default function Plot({
  title,
  options,
  inset = 0,
}: {
  title: string
  options: EChartsCoreOption
  inset?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const chart = init(ref.current!, undefined, { renderer: 'svg' })
    chart.setOption({
      animation: false,
      textStyle: { fontFamily: 'Pretendard Variable, sans-serif' },
      grid: { top: 52, left: 8, right: 14, bottom: 8, containLabel: true },
      ...options,
    })
    return () => chart.dispose()
  }, [options])
  return (
    <>
      <h3 style={{ marginRight: inset }}>{title}</h3>
      <div style={{ height: 'calc(100% - 25px)' }} ref={ref} />
    </>
  )
}
