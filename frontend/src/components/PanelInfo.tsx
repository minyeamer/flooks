import QualityInfo, { statusLabel } from './QualityInfo'
import Modal from './Modal'
import { useRef, useState } from 'react'
import type { Config, Result } from '../types'
import type { Job } from './usePanelData'
import { panelKeys } from '../utils/date'
import { applied } from '../utils/metricInfo'
import MetricDetails from './MetricDetails'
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
  const [details, inspect] = useState(false)
  const [index, choose] = useState(0)
  const d = config.dashboard
  const job = jobs[index] ?? jobs[0]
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
  const { start, end, batch, conditions } = applied(config, job)
  const key = job.key.replace(/:compare$/, '')
  const main = jobs.find((j) => j.key === key) ?? job
  const paired = jobs.find((j) => j.key === key + ':compare')
  const warnings = new Map<string, number>()
  jobs.forEach((j, i) => {
    const report = data[j.key]?.quality
    if (!report) return
    const dataset = config.charts[j.chart].dataset
    if (
      d.datePicker.single &&
      report.reportDate &&
      report.reportDate !== j.selection.dateRange.start
    ) {
      warnings.set(
        (config.datasets[dataset].name || dataset) +
          ' · 요청일 ' +
          j.selection.dateRange.start +
          ' → 기준일 ' +
          report.reportDate,
        i,
      )
    } else if (report.status === 'delayed')
      warnings.set((config.datasets[dataset].name || dataset) + ' · 수집 지연', i)
  })
  return (
    <>
      <button aria-label="조회 정보" onClick={() => ref.current?.showModal()}>
        조회 정보
        {warnings.size > 0 && (
          <span className="qualityDot" aria-hidden="true">
            !
          </span>
        )}
      </button>
      <Modal manual className="analysisDialog" ref={ref} aria-label="조회 정보">
        <div className="analysisHead">
          <h2>패널별 조회 정보</h2>
          <button onClick={() => ref.current?.close()}>닫기</button>
        </div>
        {[...warnings].map(([text, i]) => (
          <button className="qualityWarning" key={text} onClick={() => choose(i)}>
            {text} ↗
          </button>
        ))}
        <select
          aria-label="조회 패널"
          value={index}
          onChange={(e) => choose(Number(e.target.value))}
        >
          {jobs.map((j, i) => (
            <option key={j.key} value={i}>
              {i + 1}. {label(j)}
              {data[j.key] && ' · ' + statusLabel(data[j.key])}
            </option>
          ))}
        </select>
        <button onClick={() => inspect(true)}>지표 설명</button>
        {details && (
          <MetricDetails
            context={{ config, job: main, paired, result: data[key] }}
            close={() => inspect(false)}
          />
        )}
        <p>
          {ds.name} · {start} – {end}
        </p>
        {batch != null && (
          <p>
            조회 배치 · {d.datePicker.options?.find((o) => o.value === batch)?.label ?? batch}
          </p>
        )}
        {result?.comparisonDates && <p>비교 · {result.comparisonDates}</p>}
        {result ? (
          <QualityInfo result={result} dataset={ds} zone={d.timezone} />
        ) : (
          <p>{pending(key) ? '화면에 표시되면 조회합니다' : '조회 중…'}</p>
        )}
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
        <small>화면 빌드 · {new URL(import.meta.url).pathname.split('/').pop()}</small>
      </Modal>
    </>
  )
}
