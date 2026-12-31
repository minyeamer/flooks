import { legendLayout } from '../utils/plotStyle'
import type { Definition } from '../types'
import { useContext } from 'react'
import { DiscussionContext } from './Discussion'
import { MarkLineComponent, MarkAreaComponent } from 'echarts/components'
import { useRef, useLayoutEffect, useState } from 'react'
import { init, use, type EChartsCoreOption } from 'echarts/core'
import { LineChart, BarChart, PieChart } from 'echarts/charts'
import { TooltipComponent, GridComponent, LegendComponent } from 'echarts/components'
import { RangeButton, bindBrush, type Axis } from './Brush'
import { SVGRenderer } from 'echarts/renderers'
use([
  MarkLineComponent,
  MarkAreaComponent,
  LineChart,
  BarChart,
  PieChart,
  TooltipComponent,
  GridComponent,
  LegendComponent,
  SVGRenderer,
])
export default function Plot({
  title,
  options,
  position,
  target,
  horizontal,
  percent,
  inset = 0,
  select,
  touchSelect,
  axis,
}: {
  axis?: Axis
  title: string
  options: EChartsCoreOption
  position?: string
  target?: Definition['targetLine']
  horizontal?: boolean
  percent?: boolean
  inset?: number
  touchSelect?: boolean
  select?: (index: number, series: string) => void
}) {
  const goalLabel = target?.enabled
    ? (target.label || '목표') +
      ' ' +
      target.value.toLocaleString('ko-KR', {
        style: percent ? 'percent' : 'decimal',
        maximumFractionDigits: 10,
      })
    : ''
  const discussion = useContext(DiscussionContext)
  const labels = (options.xAxis as { data?: string[] })?.data ?? []
  const markers = (discussion?.threads ?? []).flatMap((t) => {
    const indices = labels.flatMap((day, i) =>
      typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && day >= t.start && day <= t.end
        ? [i]
        : [],
    )
    if (!indices.length) return []
    return [{ ...t, first: indices[0], last: indices.at(-1)! }]
  })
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
      ) {
        chart.resize()
        render()
      }
    })
    observer.observe(surface)
    // 범례 종류와 위치를 한 번에 지정해 스크롤 전환 시 축 위로 이동하지 않게 한다.
    const legend = options.legend as { bottom?: number; textStyle?: object } | undefined
    const xAxis = options.xAxis as { axisLabel?: object }
    function render() {
      const {
        offsets,
        legend: placement,
        textStyle,
      } = legendLayout(
        position || (legend?.bottom != null ? 'bottom' : 'top'),
        surface.clientWidth,
        !!mobile,
      )
      const series = Array.isArray(options.series)
        ? options.series.map((s) => (s.type === 'pie' ? { ...s, ...offsets } : s))
        : []
      const goal = target?.enabled
        ? [
            {
              [horizontal ? 'xAxis' : 'yAxis']: target.value,
              lineStyle: { color: target.color || '#e05463', type: 'dashed', width: 2 },
            },
          ]
        : []
      chart.setOption(
        {
          animation: false,
          backgroundColor: 'transparent',
          textStyle: { fontFamily: 'Pretendard Variable, sans-serif' },
          grid: { top: 52, left: 8, right: 14, bottom: 8, containLabel: true },
          ...options,
          ...(series.length ? { series } : {}),
          ...((markers.length || goal.length) && series.length
            ? {
                series: series.map((s, i) =>
                  i
                    ? s
                    : {
                        ...s,
                        markArea: {
                          silent: true,
                          itemStyle: { color: 'rgba(238,164,46,.16)' },
                          label: { show: false },
                          data: markers
                            .filter((m) => m.first !== m.last)
                            .map((m) => [{ xAxis: m.first }, { xAxis: m.last }]),
                        },
                        markLine: {
                          silent: true,
                          symbol: 'none',
                          label: { show: false },
                          lineStyle: {
                            color: dark ? '#ffc366' : '#bc6606',
                            width: 2,
                            type: 'dashed',
                          },
                          data: [...markers.map((m) => ({ xAxis: m.first })), ...goal],
                        },
                      },
                ),
              }
            : {}),
          ...(legend && {
            ...(xAxis && {
              grid: {
                ...(options.grid as object),
                containLabel: true,
                top: offsets.top + 8,
                bottom: offsets.bottom + 8,
                left: offsets.left + 8,
                right: offsets.right + 14,
              },
              xAxis: { ...xAxis, axisLabel: { ...xAxis.axisLabel, hideOverlap: true } },
            }),
            legend: {
              ...legend,
              ...placement,
              textStyle: { ...legend.textStyle, ...textStyle },
            },
          }),
        },
        true,
      )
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
          ...(xAxis && {
            xAxis: {
              axisLine: { lineStyle: { color: '#72809a' } },
              axisLabel: { color: '#c5d0e6' },
            },
            yAxis: (Array.isArray(options.yAxis) ? options.yAxis : [options.yAxis]).map(() => ({
              splitLine: { lineStyle: { color: '#37435c' } },
              axisLabel: { color: '#c5d0e6' },
            })),
          }),
          ...(Array.isArray(options.series) && {
            series: options.series.map((s) =>
              s.type === 'bar' ? { itemStyle: { borderColor: '#1b2334' } } : {},
            ),
          }),
        })
      }
    }
    render()
    const brush = axis && shade.current ? bindBrush(chart, axis, shade.current) : undefined
    let touch = false
    surface.addEventListener('pointerdown', mark, { capture: true })
    function mark(e: PointerEvent) {
      touch = e.pointerType === 'touch'
    }
    if (select)
      chart.on('click', (event) => {
        if ((!touch || touchSelect) && !brush?.blocked() && event.componentType === 'series')
          select(event.dataIndex, event.seriesName || '')
      })
    return () => {
      surface.removeEventListener('pointerdown', mark, true)
      observer.disconnect()
      brush?.dispose()
      chart.dispose()
    }
  }, [options, select, touchSelect, axis, dark, discussion, position, target, horizontal])
  return (
    <>
      <div className="plotHeading" style={{ marginRight: inset }}>
        <h3 tabIndex={title ? 0 : undefined}>{title}</h3>
        {goalLabel && (
          <span className="goalKey" title={goalLabel}>
            <span aria-hidden style={{ borderColor: target?.color || '#e05463' }} />
            {goalLabel}
          </span>
        )}
        {discussion && (
          <button
            className={'discussionBadge' + (markers.length ? ' marked' : '')}
            aria-label={title + ' 차트 댓글'}
            title={
              markers.map((m) => m.tag + ' · ' + m.start + ' – ' + m.end).join('\n') ||
              '차트 댓글'
            }
            onClick={() => discussion.open(markers.length === 1 ? markers[0].id : undefined)}
          >
            {markers.length
              ? markers[0].tag + (markers.length > 1 ? ' +' + (markers.length - 1) : '')
              : '댓글'}
          </button>
        )}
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
