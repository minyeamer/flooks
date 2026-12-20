import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  compareRange,
  comparisons,
  shift,
  validRange,
  yesterday,
  type Dates,
  type Override,
} from '../utils/date'
import type { Box, NamedRange } from '../types'
import { place } from '../utils/place'
import './periods.css'

export function periodText(d: Dates) {
  return [d.start, d.end].map((day) => day.replaceAll('-', '. ') + '.').join(' – ')
}
type Props = {
  def: NamedRange
  box: Box
  dates: Dates
  zone: string
  mode?: Override
  parent?: { name: string; dates: Dates }
  apply: (v: Override) => void
}

export function PeriodControl(props: Props) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, set] = useState(false)
  const { def, dates, box } = props
  return (
    <>
      <button
        type="button"
        ref={anchor}
        className="periodButton"
        style={place(box)}
        data-range={def.id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={def.label + ' ' + periodText(dates)}
        onClick={() => set(true)}
      >
        <span>{periodText(dates)}</span>
        <span aria-hidden>▾</span>
      </button>
      {open &&
        createPortal(
          <Calendar {...props} anchor={anchor.current!} close={() => set(false)} />,
          document.body,
        )}
    </>
  )
}

function Calendar({
  def,
  dates,
  mode,
  zone,
  parent,
  apply,
  anchor,
  close,
}: Props & { anchor: HTMLButtonElement; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, edit] = useState(dates)
  const [month, view] = useState(dates.start.slice(0, 7) + '-01')
  const [first, begin] = useState('')
  const [hover, preview] = useState('')
  const [preset, link] = useState(typeof mode === 'string' ? mode : undefined)
  const today = shift(yesterday(zone), 1)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    function position() {
      const r = anchor.getBoundingClientRect()
      el.style.left =
        Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, r.right - el.offsetWidth)) + 'px'
      const top =
        r.bottom + 6 + el.offsetHeight <= innerHeight
          ? r.bottom + 6
          : r.top - el.offsetHeight - 6
      el.style.top = Math.max(8, top) + 'px'
    }
    position()
    window.addEventListener('resize', position)
    return () => {
      window.removeEventListener('resize', position)
      el.close()
    }
  }, [anchor])
  function select(day: string) {
    link(undefined)
    if (first) {
      edit(ordered(first, day))
      begin('')
    } else {
      begin(day)
      edit({ start: day, end: day })
    }
    preview('')
  }
  function ordered(a: string, b: string) {
    return a <= b ? { start: a, end: b } : { start: b, end: a }
  }
  function reset(next: Dates) {
    edit(next)
    begin('')
    preview('')
    view(next.start.slice(0, 7) + '-01')
  }
  const range = first && hover ? ordered(first, hover) : draft
  const offset = new Date(month).getUTCDay()
  const count = (Date.parse(range.end) - Date.parse(range.start)) / 86400000 + 1
  const valid = validRange(draft)
  return (
    <dialog
      ref={dialog}
      aria-label={def.label + ' 기간 선택'}
      className="rangeCalendar"
      onCancel={close}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          close()
      }}
    >
      <div className="calendarHead">
        <b>{def.label}</b>
        {parent && (
          <select
            aria-label="기간 연결"
            value={preset || ''}
            onChange={(e) => {
              const v = e.target.value as typeof preset
              if (!v) {
                link(undefined)
                return
              }
              const next = compareRange(parent.dates, {
                mode: v === 'previous_period' ? 'previous' : v,
              })
              if (next) {
                link(v)
                reset(next)
              }
            }}
          >
            <option value="">직접 지정</option>
            {(['previous', 'week', 'month', 'year'] as const).map((k) => (
              <option key={k} value={k === 'previous' ? 'previous_period' : k}>
                {parent.name} · {comparisons[k]}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="calendarSummary" aria-live="polite">
        {periodText(range)} <b>{count}일</b>
      </div>
      <div className="calendarMonth">
        <button
          aria-label="이전 달"
          disabled={month === '0001-01-01'}
          onClick={() => view(shift(month, -1).slice(0, 7) + '-01')}
        >
          ‹
        </button>
        <strong>
          {month.slice(0, 4)}년 {Number(month.slice(5, 7))}월
        </strong>
        <button
          aria-label="다음 달"
          disabled={month === '9999-12-01'}
          onClick={() => view(shift(month, 31).slice(0, 7) + '-01')}
        >
          ›
        </button>
      </div>
      <div className="calendarDays" onMouseLeave={() => preview('')}>
        {'일월화수목금토'.split('').map((day) => (
          <span key={day}>{day}</span>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const day = shift(month, i - offset)
          const edge = day === range.start || day === range.end
          return (
            <button
              key={day}
              disabled={day < '0001-01-01' || day.startsWith('+')}
              aria-label={day}
              aria-current={day === today ? 'date' : undefined}
              aria-pressed={day >= range.start && day <= range.end}
              data-edge={edge}
              data-outside={day.slice(0, 7) !== month.slice(0, 7)}
              onMouseEnter={() => first && preview(day)}
              onClick={() => select(day)}
            >
              {Number(day.slice(-2))}
            </button>
          )
        })}
      </div>
      <div className="calendarActions">
        <small>
          {!valid
            ? '최대 90일까지 선택하세요'
            : first
              ? '종료일을 선택하세요'
              : '시작일을 선택하세요'}
        </small>
        <button onClick={close}>취소</button>
        <button
          className="primary"
          disabled={!valid}
          onClick={() => {
            apply(preset || draft)
            close()
          }}
        >
          적용
        </button>
      </div>
    </dialog>
  )
}
