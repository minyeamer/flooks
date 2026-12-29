import type { Dataset, Result } from '../types'
import './quality.css'

const labels = {
  normal: '정상',
  delayed: '지연',
  unknown: '미확인',
  empty: '빈 결과',
  failed: '조회 실패',
}
const state = (result: Result) =>
  result.error ? 'failed' : (result.quality?.status ?? 'unknown')
export const statusLabel = (result: Result) => labels[state(result)]

export default function QualityInfo({
  result,
  dataset,
  zone,
}: {
  result: Result
  dataset: Dataset
  zone: string
}) {
  const q = result.quality
  const tz = dataset.freshness?.timezone || zone
  function display(value?: string) {
    if (!value) return '미확인'
    if (value.length === 10) return value
    return new Date(value).toLocaleString('ko-KR', { timeZone: tz, hour12: false })
  }
  return (
    <div className="qualityInfo" data-status={state(result)}>
      <div>
        <b>데이터 상태</b>
        <strong>{statusLabel(result)}</strong>
      </div>
      <div>
        <span>보고서 기준일</span>
        {display(q?.reportDate)}
      </div>
      <div>
        <span>원본 수집</span>
        {display(q?.collectedAt)}
      </div>
      {q?.deadline && (
        <div>
          <span>허용 기한</span>
          {display(q.deadline)}
        </div>
      )}
      <div>
        <span>화면 조회</span>
        {display(result.receivedAt)}
      </div>
      <small>
        {tz}
        {result.source ? ' · ' + result.source : ''}
      </small>
    </div>
  )
}
