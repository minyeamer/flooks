import { useRef, useLayoutEffect, useState } from 'react'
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
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  useLayoutEffect(() => {
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.dataset.theme === 'dark'),
    )
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    return () => observer.disconnect()
  }, [])
  const ref = useRef<HTMLDivElement>(null)
  const shade = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const chart = init(ref.current!, dark ? 'dark' : undefined, { renderer: 'svg' })
    const surface = ref.current!
    const mobile = surface.closest('.mobileGrid')
    const observer = new ResizeObserver(() => {
      if (
        surface.clientWidth !== chart.getWidth() ||
        surface.clientHeight !== chart.getHeight()
      )
        chart.resize()
    })
    observer.observe(surface)
    // 범례 종류와 위치를 한 번에 지정해 스크롤 전환 시 축 위로 이동하지 않게 한다.
    const legend = options.legend as { bottom?: number; textStyle?: object } | undefined
    const xAxis = options.xAxis as { axisLabel?: object }
    const bottom = legend?.bottom != null
    chart.setOption({
      animation: false,
      backgroundColor: 'transparent',
      textStyle: { fontFamily: 'Pretendard Variable, sans-serif' },
      grid: { top: 52, left: 8, right: 14, bottom: 8, containLabel: true },
      ...options,
      ...(mobile &&
        legend && {
          grid: {
            ...(options.grid as object),
            containLabel: true,
            top: bottom ? 10 : 38,
            bottom: bottom ? 38 : 10,
          },
          legend: {
            ...legend,
            type: 'scroll',
            left: 6,
            right: 6,
            width: undefined,
            [bottom ? 'bottom' : 'top']: 4,
            pageIconSize: 11,
            pageButtonItemGap: 5,
            pageButtonGap: 8,
            textStyle: { ...legend.textStyle, fontSize: 11, width: 64, overflow: 'truncate' },
          },
          xAxis: { ...xAxis, axisLabel: { ...xAxis?.axisLabel, hideOverlap: true } },
        }),
    })
    if (mobile) chart.setOption({ tooltip: { triggerOn: 'mousemove|click', confine: true } })
    if (dark) {
      chart.setOption({
        tooltip: {
          backgroundColor: '#252f44',
          borderColor: '#526483',
          textStyle: { color: '#e4eaf8' },
        },
        legend: {
          textStyle: { color: '#d2dbee' },
          inactiveColor: '#8491ab',
          pageIconColor: '#a7bbff',
          pageTextStyle: { color: '#d2dbee' },
        },
        xAxis: {
          axisLine: { lineStyle: { color: '#72809a' } },
          axisLabel: { color: '#c5d0e6' },
        },
        yAxis: {
          splitLine: { lineStyle: { color: '#37435c' } },
          axisLabel: { color: '#c5d0e6' },
        },
        ...(Array.isArray(options.series) && {
          series: options.series.map((s) =>
            s.type === 'bar' ? { itemStyle: { borderColor: '#1b2334' } } : {},
          ),
        }),
      })
    }
    const brush = axis && shade.current ? bindBrush(chart, axis, shade.current) : undefined
    let touch = false
    surface.addEventListener('pointerdown', mark, { capture: true })
    function mark(e: PointerEvent) {
      touch = e.pointerType === 'touch'
    }
    if (select)
      chart.on('click', (event) => {
        if (!touch && !brush?.blocked() && event.componentType === 'series')
          select(event.dataIndex, event.seriesName || '')
      })
    return () => {
      surface.removeEventListener('pointerdown', mark, true)
      observer.disconnect()
      brush?.dispose()
      chart.dispose()
    }
  }, [options, select, axis, dark])
  return (
    <>
      <div className="plotHeading" style={{ marginRight: inset }}>
        <h3 tabIndex={title ? 0 : undefined}>{title}</h3>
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
