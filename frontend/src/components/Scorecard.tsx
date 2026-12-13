import type { Definition, Dataset, Result } from '../types'
import { format, change } from '../utils/format'
import styles from './Scorecard.module.css'
export default function Scorecard({ c, d, result }: { c: Definition; d: Dataset; result: Result }) {
  const { value, previous } = result,
    s = c.style,
    m = d.metrics[c.metric],
    delta = change(value, previous, c.comparisonMode)
  return (
    <div
      className={styles.card}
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
          title={'직전 기간 · ' + format(previous, m.format)}
          style={{
            fontSize: s.comparisonSize || 13,
            color: delta.startsWith('▲') ? '#E53935' : delta.startsWith('▼') ? '#1589ea' : '#727c98',
          }}
        >
          {delta}
          {value != null && previous != null && delta.includes('%') && <small> 직전 대비</small>}
        </div>
      )}
    </div>
  )
}
