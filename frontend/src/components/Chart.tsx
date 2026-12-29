import { CellContext, mobileAppearance } from './mobileAppearance'
import type { Definition, Dataset, Result } from '../types'
import Scorecard from './Scorecard'
import { useContext, lazy, Suspense } from 'react'
import Table from './Table'
import PivotTable from './PivotTable'

const LineChart = lazy(() => import('./LineChart'))
const BarChart = lazy(() => import('./BarChart'))

export default function Chart({
  c,
  d,
  result,
}: {
  c: Definition
  d: Dataset
  result?: Result
}) {
  const cell = useContext(CellContext)
  c = mobileAppearance(c, cell)
  if (!result || result.error)
    return (
      <div className={result ? 'error' : 'loading'}>
        {c.title || d.metrics[c.metric]?.label}
        <br />
        {result?.error || '조회 중…'}
      </div>
    )
  if (c.type === 'scorecard') return <Scorecard {...{ c, d, result }} />
  const rows = result.rows || []
  if (!rows.length || (c.type === 'table' && !rows.some((r) => r._depth)))
    return <div className="loading">{c.title} · 데이터 없음</div>
  const Component = { line: LineChart, bar: BarChart, table: Table, pivot: PivotTable }[c.type]!
  const { padding, background, color, valueSize, titleSize } = c.style
  return (
    <div
      className="chartSurface"
      style={
        {
          height: '100%',
          padding: padding ?? 0,
          background,
          color,
          '--bodySize': valueSize ? valueSize + 'px' : undefined,
          '--headingSize': titleSize ? titleSize + 'px' : undefined,
        } as React.CSSProperties
      }
    >
      {cell?.chartTitle && ['table', 'pivot'].includes(c.type) && <h3>{cell.chartTitle}</h3>}
      <Suspense fallback={<div className="loading">차트 준비 중…</div>}>
        <Component end={result.end} {...{ c, d, rows }} />
      </Suspense>
    </div>
  )
}
