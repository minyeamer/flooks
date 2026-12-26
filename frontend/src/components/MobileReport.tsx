import { createContext } from 'react'
import type { PivotOrder } from '../utils/pivot'
import type { Config, Result } from '../types'
import { format } from '../utils/format'
import './mobileReport.css'

export const ReportContext = createContext<{
  mobile: boolean
  orders: Map<string, PivotOrder>
} | null>(null)
export function panelRef(p: Config['dashboard']['panels'][number], index: number) {
  return 'panels:' + (p.id || p.mobileId || '@' + index)
}
export function metricDifference(
  config: Pick<Config, 'dashboard' | 'charts' | 'datasets'>,
  keys: string[],
  data: Record<string, Result | undefined>,
  refs: string[],
  draft = false,
) {
  if (refs.length !== 2) return null
  const { panels, datePicker, dateRanges } = config.dashboard
  const indices = refs.map((ref) =>
    draft ? keys.indexOf(ref) : panels.findIndex((p, i) => panelRef(p, i) === ref),
  )
  const [a, b] = indices.map((i) => panels[i])
  if (!a || !b || a.chart !== b.chart) return null
  const c = config.charts[a.chart]
  const periods = indices.map((i) => panels[i].rangeId || datePicker.rangeId || 'primary')
  if (c.type !== 'scorecard' || periods[0] === periods[1]) return null
  const names = periods.map((id) => dateRanges?.find((r) => r.id === id)?.label || id)
  const [x, y] = indices.map((i) => data[keys[i]])
  const diff = x?.value == null || y?.value == null ? null : x.value - y.value
  const style = c.columnStyles?.[c.metric]
  const kind = style?.format || c.format || config.datasets[c.dataset].metrics[c.metric].format
  return (
    <div className="mobileDiff">
      증감 ({names.join(' − ')})　
      <b>
        {diff == null
          ? '—'
          : (diff > 0 ? '+' : '') +
            format(
              diff,
              kind === 'percent' ? 'points' : kind,
              c.decimals,
              kind === 'percent' ? { ...style, format: 'points' } : style,
            )}
      </b>
    </div>
  )
}
