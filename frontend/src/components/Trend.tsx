import CsvExport, { metricCell, changeCell } from './CsvExport'
import Modal from './Modal'
import { createContext, lazy, Suspense, useLayoutEffect, useState } from 'react'
import type { Config, Selection, Definition } from '../types'
import { accepts, type Cross } from '../utils/cross'
import { api } from '../api'
import { compareRange, comparisons, shift, type Comparison } from '../utils/date'
import { change, format } from '../utils/format'
import { alignDays, type Point } from '../utils/trend'
import './trend.css'

const Plot = lazy(() => import('./Plot'))
export const TrendContext = createContext<((card: Definition) => void) | null>(null)

export default function Trend({
  config,
  sel,
  card,
  choice,
  close,
}: {
  config: Config
  sel: Selection & { cross?: Cross[] }
  card: Definition
  choice: Comparison
  close: () => void
}) {
  const dataset = config.datasets[card.dataset]
  const metric = dataset.metrics[card.metric]
  const fixed =
    sel.cross?.some((p) => accepts(config, card.id, p) && p.fields[dataset.dateField]) ||
    config.dashboard.filters.some(
      (f) => f.field === config.datasets[f.dataset].dateField && sel.filters[f.id]?.length,
    )
  const [span, setSpan] = useState(
    !fixed &&
      (!card.comparison || choice.mode !== 'custom') &&
      sel.dateRange.start === sel.dateRange.end
      ? 14
      : 0,
  )
  const [rows, setRows] = useState<Point[]>()
  const [error, fail] = useState(false)
  const [retry, refresh] = useState(0)
  const end = sel.dateRange.end
  const start = span ? shift(end, 1 - span) : sel.dateRange.start
  const prior = card.comparison ? compareRange({ start, end }, choice) : undefined
  const compareStart = prior?.start
  // 새 날짜에 이전 응답이 한 프레임 표시되지 않도록 그리기 전에 초기화한다.
  useLayoutEffect(() => {
    const controller = new AbortController()
    setRows(undefined)
    fail(false)
    api<{ rows: Point[] }>(
      'trend',
      {
        ...sel,
        dashboard: config.dashboard.id,
        charts: [card.id],
        dateRange: { start, end },
        compareStart,
        refresh: retry > 0,
      },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) setRows(res.rows)
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [start, end, compareStart, sel, card.id, config.dashboard.id, retry])
  const dates = (from: string) =>
    Array.from({ length: 1 + (Date.parse(end) - Date.parse(start)) / 86400000 }, (_, i) =>
      shift(from, i),
    )
  const points = alignDays(dates(start), compareStart ? dates(compareStart) : [], rows || [])
  const display = (n: number | null) =>
    format(n, card.format || metric.format, card.decimals, card.columnStyles?.[card.metric])
  const axis = (n: number) =>
    format(
      n,
      metric.format === 'percent' ? 'percent' : 'compact_ko',
      null,
      card.columnStyles?.[card.metric],
    )
  const name = comparisons[choice.mode]
  const options = {
    color: ['#4058cd', '#d27a18'],
    legend: { top: 6 },
    tooltip: {
      trigger: 'axis',
      renderMode: 'richText',
      formatter: (items: { dataIndex: number }[]) => {
        if (!items.length) return ''
        const p = points[items[0].dataIndex]
        return (
          p.day +
          '  ' +
          display(p.value) +
          (prior ? '\n' + p.priorDay + '  ' + display(p.prior) : '')
        )
      },
    },
    xAxis: {
      type: 'category',
      data: points.map((p) => p.day.slice(5).replace('-', '/')),
      axisLabel: { hideOverlap: true },
    },
    yAxis: { type: 'value', scale: true, axisLabel: { formatter: axis } },
    series: [
      { type: 'line', name: '조회 기간', data: points.map((p) => p.value) },
      ...(prior
        ? [
            {
              type: 'line',
              name,
              lineStyle: { type: 'dashed' },
              data: points.map((p) => p.prior),
            },
          ]
        : []),
    ],
  }
  return (
    <Modal className="explore trend" aria-labelledby="trendTitle" onCancel={close}>
      <div className="exploreHead">
        <h2 id="trendTitle">{card.title || metric.label} · 일별 추이</h2>
        <button onClick={close}>닫기</button>
      </div>
      <div className="explorePath">
        {[0, 7, 14, 30].map((n) => (
          <button
            key={n}
            disabled={
              !!n &&
              (fixed ||
                (!!card.comparison && !compareRange({ start: shift(end, 1 - n), end }, choice)))
            }
            aria-pressed={n === span}
            onClick={() => {
              setSpan(n)
              refresh(0)
            }}
          >
            {n ? '최근 ' + n + '일' : '선택 기간'}
          </button>
        ))}
        {fixed && <small>날짜 필터 적용 중</small>}
      </div>
      <p>
        {start} – {end}
        {prior && (
          <>
            　·　{name} {prior.start} – {prior.end}
          </>
        )}
      </p>
      {error ? (
        <p role="alert">
          추이를 불러오지 못했습니다.{' '}
          <button onClick={() => refresh((v) => v + 1)}>다시 시도</button>
        </p>
      ) : !rows ? (
        <p role="status">일별 추이 조회 중…</p>
      ) : !points.some((p) => p.value != null || p.prior != null) ? (
        <p>데이터 없음</p>
      ) : (
        <>
          <div style={{ height: 240 }}>
            <Suspense fallback="차트 준비 중…">
              <Plot title="" options={options} />
            </Suspense>
          </div>
          <CsvExport
            inline
            target={{
              dashboard: config.dashboard.id,
              chart: card.id,
              title: (card.title || metric.label) + ' 일별 추이',
            }}
            headers={['날짜', '조회 값', ...(prior ? ['비교 날짜', '비교 값', '증감'] : [])]}
            count={points.length}
            row={(i, f) => {
              const p = points[i]
              return [
                p.day,
                metricCell(
                  p.value,
                  f,
                  card.format || metric.format,
                  card.decimals,
                  card.columnStyles?.[card.metric],
                ),
                ...(prior
                  ? [
                      p.priorDay,
                      metricCell(
                        p.prior,
                        f,
                        card.format || metric.format,
                        card.decimals,
                        card.columnStyles?.[card.metric],
                      ),
                      changeCell(p.value, p.prior, card.comparisonMode, f),
                    ]
                  : []),
              ]
            }}
          />
          <div className="scroll">
            <table aria-label="일별 값">
              <thead>
                <tr>
                  <th>날짜</th>
                  <th>조회 값</th>
                  {prior && (
                    <>
                      <th>비교 날짜</th>
                      <th>비교 값</th>
                      <th>증감</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.day}>
                    <td>{p.day}</td>
                    <td>{display(p.value)}</td>
                    {prior && (
                      <>
                        <td>{p.priorDay}</td>
                        <td>{display(p.prior)}</td>
                        <td>{change(p.value, p.prior, card.comparisonMode)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  )
}
