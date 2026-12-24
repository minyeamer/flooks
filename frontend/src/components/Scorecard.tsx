import CsvExport, { metricCell, changeCell } from './CsvExport'
import { useContext } from 'react'
import { TrendContext } from './Trend'
import type { Definition, Dataset, Result } from '../types'
import { format, change } from '../utils/format'
import styles from './Scorecard.module.css'
export default function Scorecard({
  c,
  d,
  result,
}: {
  c: Definition
  d: Dataset
  result: Result
}) {
  const open = useContext(TrendContext)
  const inspect = c.timeRange?.mode ? null : open
  const { value, previous } = result,
    s = c.style,
    m = d.metrics[c.metric],
    delta = change(value, previous, c.comparisonMode)
  const basis = result.comparisonLabel || '직전 기간'
  const label = basis === '직전 기간' ? '직전' : basis === '직접 지정' ? '지정일' : basis
  return (
    <>
      <CsvExport
        headers={[
          c.title || m.label,
          ...(c.comparison ? [basis + ' ' + (result.comparisonDates || ''), '증감'] : []),
        ]}
        count={1}
        row={(_, f) => [
          metricCell(value, f, c.format || m.format, c.decimals),
          ...(c.comparison
            ? [
                metricCell(previous, f, m.format),
                changeCell(value, previous, c.comparisonMode, f),
              ]
            : []),
        ]}
      />
      <div
        className={styles.card}
        role={inspect ? 'button' : undefined}
        tabIndex={inspect ? 0 : undefined}
        aria-label={inspect ? (c.title || m.label) + ' 일별 추이' : undefined}
        onClick={() => inspect?.(c)}
        onKeyDown={(e) => {
          if (inspect && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            inspect(c)
          }
        }}
        style={{
          background: s.background || '#ECEFF8',
          color: s.color || '#353943',
          padding: s.padding ?? 10,
        }}
      >
        <div style={{ fontSize: s.titleSize || 14 }}>{c.title || m.label}</div>
        <div style={{ fontSize: s.valueSize || 28 }} title={format(value, m.format)}>
          {format(value, c.format || m.format, c.decimals)}
        </div>
        {c.comparison && (
          <div
            title={[basis, result.comparisonDates, format(previous, m.format)]
              .filter(Boolean)
              .join(' · ')}
            style={{
              fontSize: s.comparisonSize || 13,
              color: delta.startsWith('▲')
                ? 'var(--increase, #E53935)'
                : delta.startsWith('▼')
                  ? 'var(--decrease, #1589ea)'
                  : 'var(--muted, #727c98)',
            }}
          >
            {delta}
            {value != null && previous != null && delta.includes('%') && (
              <small> {label} 대비</small>
            )}
          </div>
        )}
      </div>
    </>
  )
}
