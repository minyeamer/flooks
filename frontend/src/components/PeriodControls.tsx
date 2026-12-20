import { useState } from 'react'
import { comparisons, validRange, type Dates, type Override } from '../utils/date'
import type { NamedRange } from '../types'
import './periods.css'

export function PeriodControl({
  def,
  dates,
  mode,
  apply,
  parent,
}: {
  def: NamedRange
  dates: Dates
  mode: Override | undefined
  apply: (v: Override) => void
  parent: string
}) {
  const [draft, edit] = useState(dates)
  const [preset, set] = useState(typeof mode === 'string' ? mode : 'custom')
  return (
    <form
      className="periodForm"
      aria-label={def.label}
      onSubmit={(e) => {
        e.preventDefault()
        if (validRange(draft)) apply(draft)
      }}
    >
      <b>{def.label}</b>
      <select
        aria-label={def.label + ' 연결'}
        title={parent + ' 기준'}
        value={preset}
        onChange={(e) => {
          const v = e.target.value
          set(v)
          if (v !== 'custom') apply(v as NamedRange['preset'] & string)
        }}
      >
        {Object.entries(comparisons).map(([k, v]) => (
          <option value={k === 'previous' ? 'previous_period' : k} key={k}>
            {k === 'custom' ? v : parent + ' · ' + v}
          </option>
        ))}
      </select>
      {preset === 'custom' ? (
        <>
          {(['start', 'end'] as const).map((k, i) => (
            <input
              key={k}
              type="date"
              required
              aria-label={def.label + (i ? ' 종료일' : ' 시작일')}
              value={draft[k]}
              onChange={(e) => edit({ ...draft, [k]: e.target.value })}
            />
          ))}
          <button className="primary" disabled={!validRange(draft)}>
            적용
          </button>
          {!validRange(draft) && <small>1~90일을 선택하세요</small>}
        </>
      ) : (
        <span>
          {dates.start} – {dates.end}
        </span>
      )}
    </form>
  )
}
