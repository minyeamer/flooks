import { useState } from 'react'
import { changePeriod, periodList, type Draft, type Item, type Session } from './model'
import type { NamedRange } from '../types'

export function Periods({
  draft,
  item,
  session,
  commit,
  patch,
}: {
  draft: Draft
  item: Item
  session: Session
  commit: (v: Draft) => void
  patch: (v: Partial<Item['box']>) => void
}) {
  const ranges = periodList(draft)
  const b = item.box
  const root = ranges[0].id
  const [error, report] = useState('')
  if (item.kind === 'datePicker' || item.kind === 'period') {
    if (b.single || b.parameter) return null
    const r = ranges.find((v) => v.id === (b.id || root))!
    function update(change: Partial<NamedRange>) {
      try {
        commit(changePeriod(draft, r.id, change))
        report('')
      } catch {
        report('영문자 또는 밑줄로 시작하는 고유한 변수명을 입력하세요.')
      }
    }
    const depends = (v: NamedRange): boolean =>
      v.id === r.id ||
      (!!v.relativeTo && ranges.some((t) => t.id === v.relativeTo && depends(t)))
    return (
      <div className="list">
        <label>
          날짜 변수명
          <input
            key={r.id}
            defaultValue={r.id}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={(e) => {
              const id = e.target.value.trim()
              if (id !== r.id) update({ id })
              e.target.value = r.id
            }}
          />
        </label>
        {error && <small role="alert">{error}</small>}
        <label>
          표시 이름
          <input value={r.label} onChange={(e) => update({ label: e.target.value })} />
        </label>
        <label>
          기준 기간
          <select
            value={r.relativeTo || ''}
            onChange={(e) =>
              update(
                e.target.value
                  ? {
                      relativeTo: e.target.value,
                      default: undefined,
                      preset: 'previous_period',
                    }
                  : { relativeTo: undefined, preset: undefined, default: 'yesterday' },
              )
            }
          >
            <option value="">독립 기간</option>
            {ranges
              .filter((t) => !depends(t))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label} · {t.id}
                </option>
              ))}
          </select>
        </label>
        {r.relativeTo ? (
          <select
            aria-label="연결 방식"
            value={r.preset}
            onChange={(e) => update({ preset: e.target.value as NamedRange['preset'] })}
          >
            <option value="previous_period">직전 기간</option>
            <option value="week">전주</option>
            <option value="month">전월</option>
            <option value="year">전년</option>
          </select>
        ) : (
          <select
            aria-label="기본 기간"
            value={r.default || 'yesterday'}
            onChange={(e) => update({ default: e.target.value as NamedRange['default'] })}
          >
            <option value="yesterday">어제</option>
            <option value="last_7_days">최근 7일</option>
            <option value="last_30_days">최근 30일</option>
          </select>
        )}
      </div>
    )
  }
  if (ranges.length < 2) return null
  const chart = b.chart ? draft.charts[b.chart] : undefined
  if (
    !chart &&
    !(item.kind === 'filters' && b.field === session.datasets[b.dataset || '']?.dateField)
  )
    return null
  const id = b.rangeId || root
  return (
    <>
      <label>
        조회 기간
        <select
          value={id}
          onChange={(e) =>
            patch({
              rangeId: e.target.value,
              compareTo: b.compareTo === e.target.value ? undefined : b.compareTo,
            })
          }
        >
          {ranges.map((r) => (
            <option value={r.id} key={r.id}>
              {r.label} · {r.id}
            </option>
          ))}
        </select>
      </label>
      {(b.compareTo ||
        chart?.type === 'table' ||
        (chart?.type === 'line' &&
          chart.x === session.datasets[chart.dataset].dateField &&
          !chart.timeRange?.mode)) && (
        <label>
          함께 비교
          <select
            value={b.compareTo || ''}
            onChange={(e) => patch({ compareTo: e.target.value || undefined })}
          >
            <option value="">사용 안 함</option>
            {ranges
              .filter((r) => r.id !== id)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} · {r.id}
                </option>
              ))}
          </select>
        </label>
      )}
    </>
  )
}
