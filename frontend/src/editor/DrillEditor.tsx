import { useState } from 'react'
import type { Dataset, Definition } from '../types'
import { drillStarts } from '../utils/explore'
import './drillEditor.css'

export function DrillEditor({
  c,
  d,
  change,
}: {
  c: Definition
  d: Dataset
  change: (path?: string[]) => void
}) {
  const starts = drillStarts(c)
  const [start, choose] = useState('')
  const fields = Object.keys(d.dimensions)
  const route = c.drillPath || [starts.includes(start) ? start : starts[0]]
  const label = (id: string) => d.dimensions[id]?.label || id
  function save(next: string[]) {
    choose(next[0])
    change(next.length >= 2 ? next : undefined)
  }
  function swap(index: number, delta: number) {
    const next = [...route]
    const dest = index + delta
    next[index] = route[dest]
    next[dest] = route[index]
    save(next)
  }
  return (
    <section className="drillEditor">
      <h4>상세 분석 경로</h4>
      <p>
        드릴다운 모드에서 시작 항목을 선택하면 다음 단계로 이동합니다. 경로에 추가한 필드는 이
        차트를 보는 사용자에게 공개됩니다.
      </p>
      {fields.length < 2 ? (
        <small>측정기준이 두 개 이상 필요합니다.</small>
      ) : (
        <>
          <label>
            시작 측정기준
            <select
              value={route[0]}
              onChange={(e) =>
                c.drillPath ? save([e.target.value, ...route.slice(1)]) : choose(e.target.value)
              }
            >
              {starts.map((id) => (
                <option key={id} value={id} disabled={route.slice(1).includes(id)}>
                  {label(id)}
                </option>
              ))}
            </select>
          </label>
          {route.slice(1).map((id, i) => (
            <div key={id} className="drillStep">
              <span>{i + 2}</span>
              <select
                aria-label={i + 2 + '단계 측정기준'}
                value={id}
                onChange={(e) => save(route.map((v) => (v === id ? e.target.value : v)))}
              >
                {fields
                  .filter((k) => k === id || !route.includes(k))
                  .map((k) => (
                    <option key={k} value={k}>
                      {label(k)}
                    </option>
                  ))}
              </select>
              <button
                aria-label={label(id) + ' 위로'}
                disabled={!i}
                onClick={() => swap(i + 1, -1)}
              >
                ↑
              </button>
              <button
                aria-label={label(id) + ' 아래로'}
                disabled={i === route.length - 2}
                onClick={() => swap(i + 1, 1)}
              >
                ↓
              </button>
              <button
                aria-label={label(id) + ' 단계 삭제'}
                onClick={() => save(route.filter((v) => v !== id))}
              >
                ×
              </button>
            </div>
          ))}
          {route.length < Math.min(9, fields.length) && (
            <select
              aria-label="상세 분석 단계 추가"
              value=""
              onChange={(e) => save([...route, e.target.value])}
            >
              <option value="" disabled>
                ＋ 다음 단계 추가
              </option>
              {fields
                .filter((k) => !route.includes(k))
                .map((k) => (
                  <option key={k} value={k}>
                    {label(k)}
                  </option>
                ))}
            </select>
          )}
          {c.drillPath ? (
            <>
              <small>{route.map(label).join(' → ')}</small>
              <button onClick={() => save([route[0]])}>경로 해제</button>
            </>
          ) : (
            <small>다음 단계를 추가하기 전까지 수동 분석을 사용합니다.</small>
          )}
        </>
      )}
    </section>
  )
}
