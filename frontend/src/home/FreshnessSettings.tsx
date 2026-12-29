import type { Catalog, Freshness } from './catalog'

export default function FreshnessSettings({
  doc,
  editing,
  change,
}: {
  doc: Catalog
  editing: boolean
  change: (value: Freshness | undefined) => void
}) {
  const rule = doc.freshness
  const fields = Object.entries(doc.dimensions).filter(([, f]) =>
    ['date', 'datetime', 'timestamp'].includes(f.type || ''),
  )
  if (!editing)
    return rule ? (
      <div>
        <b>데이터 갱신 기준</b>
        <small>
          {doc.dimensions[rule.field]?.label || rule.field} · 기준일{' '}
          {rule.dayOffset ? '다음 날' : '당일'} {rule.expectedAt} ({rule.timezone}) · 허용 지연{' '}
          {rule.graceMinutes}분
        </small>
      </div>
    ) : null
  return (
    <details className="freshSettings" open={!!rule}>
      <summary>데이터 갱신 기준 · {rule ? '설정됨' : '미설정'}</summary>
      <label>
        원본 수집 시각 필드
        <select
          value={rule?.field || ''}
          onChange={(e) =>
            change(
              e.target.value
                ? {
                    timezone: 'Asia/Seoul',
                    dayOffset: 0,
                    expectedAt: '09:00',
                    graceMinutes: 30,
                    ...rule,
                    field: e.target.value,
                  }
                : undefined,
            )
          }
        >
          <option value="">사용 안 함</option>
          {fields.map(([id, f]) => (
            <option key={id} value={id}>
              {f.label} · {id}
            </option>
          ))}
        </select>
      </label>
      <small>
        보고서 기준일은 {doc.dateField}의 최댓값입니다. 원본에서 실제로 수집한 날짜 또는 시각을
        선택하세요.
      </small>
      {rule && (
        <div>
          <label>
            갱신일
            <select
              value={rule.dayOffset}
              onChange={(e) => change({ ...rule, dayOffset: +e.target.value })}
            >
              <option value={0}>기준일 당일</option>
              <option value={1}>기준일 다음 날</option>
            </select>
          </label>
          <label>
            기대 갱신 시각
            <input
              type="time"
              value={rule.expectedAt}
              onChange={(e) => change({ ...rule, expectedAt: e.target.value })}
            />
          </label>
          <label>
            시간대
            <input
              value={rule.timezone}
              placeholder="Asia/Seoul"
              onChange={(e) => change({ ...rule, timezone: e.target.value })}
            />
          </label>
          <label>
            허용 지연 (분)
            <input
              type="number"
              min={0}
              max={1440}
              value={rule.graceMinutes}
              onChange={(e) => change({ ...rule, graceMinutes: +e.target.value })}
            />
          </label>
        </div>
      )}
    </details>
  )
}
