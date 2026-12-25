import Modal from './Modal'
import { useRef, useState } from 'react'
import type { Config, Result } from '../types'
import type { Job } from './usePanelData'
import { panelKeys, shift } from '../utils/date'
export function PanelInfo({
  config,
  jobs,
  pending,
  data,
  names,
}: {
  config: Config
  jobs: Job[]
  pending: (key: string) => boolean
  data: Record<string, Result>
  names: Record<string, string>
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [index, choose] = useState(0)
  const d = config.dashboard
  const job = jobs[index]
  if (!job) return null
  const keys = panelKeys(d.panels)
  function label(j: Job) {
    const p = d.panels[keys.indexOf(j.key.replace(/:compare$/, ''))]
    const c = config.charts[j.chart]
    const id = j.key.endsWith(':compare')
      ? p.compareTo!
      : p.rangeId || d.datePicker.rangeId || 'primary'
    return (
      names[id] +
      ' · ' +
      (c.title || config.datasets[c.dataset].metrics[c.metric]?.label || c.id)
    )
  }
  const c = config.charts[job.chart],
    ds = config.datasets[c.dataset],
    result = data[job.key]
  const { dateRange, filters, cross, batch } = job.selection
  const conditions = d.filters
    .filter((f) => filters[f.id]?.length && (!f.scope?.length || f.scope.includes(c.id)))
    .map((f) => ({ field: f.field, operator: f.operator, value: filters[f.id] }))
  conditions.push(...(c.filters || []))
  for (const p of cross)
    for (const [field, value] of Object.entries(p.fields))
      conditions.push({ field, operator: 'in', value })
  return (
    <>
      <button onClick={() => ref.current?.showModal()}>조회 정보</button>
      <Modal manual className="analysisDialog" ref={ref} aria-label="조회 정보">
        <div className="analysisHead">
          <h2>패널별 조회 정보</h2>
          <button onClick={() => ref.current?.close()}>닫기</button>
        </div>
        <small>화면 빌드 · {new URL(import.meta.url).pathname.split('/').pop()}</small>
        <select
          aria-label="조회 패널"
          value={index}
          onChange={(e) => choose(Number(e.target.value))}
        >
          {jobs.map((j, i) => (
            <option key={j.key} value={i}>
              {i + 1}. {label(j)}
            </option>
          ))}
        </select>
        <p>
          {ds.name} ·{' '}
          {c.timeRange?.mode === 'trailing'
            ? shift(dateRange.end, 1 - c.timeRange.days)
            : dateRange.start}{' '}
          – {dateRange.end}
        </p>
        {batch != null && (
          <p>
            조회 배치 · {d.datePicker.options?.find((o) => o.value === batch)?.label ?? batch}
          </p>
        )}
        {result?.comparisonDates && <p>비교 · {result.comparisonDates}</p>}
        <p>
          {!result
            ? pending(job.key.replace(/:compare$/, ''))
              ? '화면에 표시되면 조회합니다'
              : '조회 중…'
            : result.error
              ? '조회 실패'
              : result.receivedAt
                ? new Date(result.receivedAt).toLocaleString('ko-KR', {
                    timeZone: d.timezone,
                  }) +
                  ' (' +
                  d.timezone +
                  ') · ' +
                  result.source
                : '조회 기록 없음'}
        </p>
        <h3>적용 조건</h3>
        {conditions.length ? (
          conditions.map(({ field, operator, value }, i) => (
            <p key={i}>
              {ds.dimensions[field]?.label || field} · {operator} · {value.join(', ')}
            </p>
          ))
        ) : (
          <p>추가 조건 없음</p>
        )}
      </Modal>
    </>
  )
}
