import { useContext, useState } from 'react'
import { TableContext } from './TableSettings'
import { viewerChart } from '../utils/tableOptions'
import { createPortal } from 'react-dom'
import { format } from '../utils/format'
import type { Config, Result } from '../types'
import { applied, metricsFor } from '../utils/metricInfo'
import { metricNotes, noteKeys } from '../home/datasetModel'
import type { Job } from './usePanelData'
import QualityInfo from './QualityInfo'
import Modal from './Modal'
import './metricDetails.css'

export type MetricContext = { config: Config; job: Job; paired?: Job; result?: Result }
const operators: Record<string, string> = {
  eq: '일치',
  contains: '포함',
  between: '범위',
  in: '다음 중 하나',
}
const range = (start: string, end: string) => (start === end ? start : start + ' – ' + end)
function Conditions({ config, job, label }: { config: Config; job: Job; label: string }) {
  const { start, end, comparison, conditions, batch } = applied(config, job)
  const ds = config.datasets[config.charts[job.chart].dataset]
  return (
    <div className="metricRange">
      <strong>{label}</strong> {range(start, end)}
      {comparison && <div>비교 기간 · {range(comparison.start, comparison.end)}</div>}
      {batch != null && (
        <div>
          조회 배치 ·{' '}
          {config.dashboard.datePicker.options?.find((o) => o.value === batch)?.label ?? batch}
        </div>
      )}
      {conditions.length ? (
        conditions.map(({ field, operator, value, source }, i) => (
          <p key={i}>
            <small>{source}</small> {ds.dimensions[field]?.label || field} ·{' '}
            {operators[operator] || operator} · {value.join(', ')}
          </p>
        ))
      ) : (
        <p>추가 조건 없음</p>
      )}
    </div>
  )
}
export default function MetricDetails({
  context,
  close,
  download,
}: {
  context: MetricContext
  close: () => void
  download?: () => void
}) {
  const { config, job, paired, result } = context
  const c = config.charts[job.chart]
  const ds = config.datasets[c.dataset]
  const ids = metricsFor(viewerChart(c, useContext(TableContext)?.settings[c.id]))
  const [id, select] = useState(ids[0])
  const field = ds.metrics[id]
  if (!field) return null
  return createPortal(
    <Modal
      className="metricDetails"
      aria-label="지표 설명"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="metricTop">
        <h2>지표 설명</h2>
        {download && <button onClick={download}>CSV 다운로드</button>}
        <button aria-label="닫기" onClick={close}>
          ✕
        </button>
      </div>
      <div className="metricBody">
        <small>{c.title || ds.name}</small>
        {ids.length > 1 ? (
          <select aria-label="지표 선택" value={id} onChange={(e) => select(e.target.value)}>
            {ids.map((k) => (
              <option key={k} value={k}>
                {ds.metrics[k]?.label || k}
                {k === c.denominator ? ' · 분모' : ''}
              </option>
            ))}
          </select>
        ) : (
          <h3>{field.label}</h3>
        )}
        <code>{id}</code>
        {c.type === 'scorecard' && result && !result.error && (
          <p>
            조회 값 ·{' '}
            <strong>
              {format(result.value, c.format || field.format, c.decimals, c.columnStyles?.[id])}
            </strong>
          </p>
        )}
        {result && (
          <QualityInfo result={result} dataset={ds} zone={config.dashboard.timezone} />
        )}
        <p>{field.description || '직접 작성한 설명이 없습니다.'}</p>
        <dl>
          {noteKeys.map(
            (k) =>
              (field[k] || k === 'aggregation' || k === 'unit') && (
                <div key={k}>
                  <dt>{metricNotes[k]}</dt>
                  <dd>{field[k] || '미등록'}</dd>
                </div>
              ),
          )}
        </dl>
        {c.denominator && id !== c.denominator && (
          <p>그래프 비중 기준 · {ds.metrics[c.denominator]?.label}</p>
        )}
        <h4>조회 기간과 적용 조건</h4>
        <Conditions config={config} job={job} label={paired ? '기준 기간' : '조회 기간'} />
        {paired && <Conditions config={config} job={paired} label="비교 기간" />}
        <h4>데이터 출처</h4>
        <strong>{ds.name}</strong>
        <p>{ds.origin || '데이터셋 출처 미등록'}</p>
        {ds.description && <p>{ds.description}</p>}
        <p>필드 출처 · {field.origin || '미등록'}</p>
        {ds.dbtModel && (
          <>
            <h4>dbt 모델</h4>
            <code>{ds.dbtModel}</code>
            {ds.dbtDescription && <p>{ds.dbtDescription}</p>}
            {field.dbtColumn && <p>dbt 칼럼 · {field.dbtColumn}</p>}
            {field.dbtDescription && <p>dbt 칼럼 설명 · {field.dbtDescription}</p>}
            {!!ds.dbtParents?.length && (
              <details>
                <summary>직접 참조한 모델과 원본 · {ds.dbtParents.length}개</summary>
                {ds.dbtParents.map((p) => (
                  <code key={p}>{p}</code>
                ))}
              </details>
            )}
          </>
        )}
        <a
          target="_blank"
          rel="noreferrer"
          href={'?' + new URLSearchParams({ home: 'dataset', id: c.dataset, metric: id })}
        >
          데이터셋 문서에서 이 지표 보기 ↗
        </a>
      </div>
    </Modal>,
    document.body,
  )
}
