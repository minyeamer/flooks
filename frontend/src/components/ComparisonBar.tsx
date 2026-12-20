import { useState } from 'react'
import { comparisons, shift, type Comparison } from '../utils/date'

export default function ComparisonBar({
  choice,
  period,
  start,
  apply,
}: {
  choice: Comparison
  period: { start: string; end: string }
  start: string
  apply: (next: Comparison) => void
}) {
  const [draft, setDraft] = useState(choice.custom || period.start)
  return (
    <div className="crossBar" style={{ position: 'static' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        카드 비교
        <select
          aria-label="카드 비교"
          style={{
            font: 'inherit',
            border: '1px solid #c9d1e8',
            borderRadius: 6,
            padding: '5px 8px',
            color: '#28326a',
            background: '#f6f8ff',
          }}
          value={choice.mode}
          onChange={(e) => {
            const mode = e.target.value as Comparison['mode']
            apply(mode === 'custom' ? { mode, custom: period.start } : { mode })
          }}
        >
          {Object.entries(comparisons).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {choice.mode === 'custom' && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            apply({ mode: 'custom', custom: draft })
          }}
        >
          <input
            type="date"
            aria-label="비교 시작일"
            min="0001-01-01"
            max={shift(start, -1)}
            required
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button disabled={!draft || draft >= start || draft === period.start}>
            비교 적용
          </button>
        </form>
      )}
      <strong>
        {period.start}
        {period.start !== period.end && ' – ' + period.end}
      </strong>
      <small>
        {period.end >= start ? '조회 기간과 일부 겹침 · ' : ''}조회 기간과 동일한 일수
      </small>
      {choice.mode !== 'previous' && (
        <button onClick={() => apply({ mode: 'previous' })}>직전 기간으로 복원</button>
      )}
    </div>
  )
}
