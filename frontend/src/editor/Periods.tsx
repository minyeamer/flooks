import { fresh, type Draft, type Item, type Session } from './model'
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
  const list = draft.dateRanges ?? []
  const primary = list.find((r) => r.id === 'primary') ?? { id: 'primary', label: '조회 기간' }
  const ranges = [primary, ...list.filter((r) => r.id !== 'primary')]
  const b = item.box
  if (item.kind === 'datePicker') {
    if (b.single || b.parameter) return null
    const save = (dateRanges: NamedRange[]) => commit({ ...draft, dateRanges })
    function add(copy?: NamedRange) {
      const id = fresh('period', Object.fromEntries(ranges.map((r) => [r.id, true])))
      save([
        ...ranges,
        copy
          ? { ...copy, id, label: copy.label + ' 복사' }
          : {
              id,
              label: '비교 기간 ' + ranges.length,
              relativeTo: 'primary',
              preset: 'previous_period',
            },
      ])
    }
    return (
      <details open>
        <summary>기간 변수</summary>
        {ranges.map((r) => {
          const update = (change: Partial<NamedRange>) =>
            save(ranges.map((v) => (v === r ? { ...v, ...change } : v)))
          const used =
            draft.items.some((i) => i.box.rangeId === r.id || i.box.compareTo === r.id) ||
            ranges.some((v) => v.relativeTo === r.id)
          const depends = (v: NamedRange): boolean =>
            v.id === r.id ||
            (!!v.relativeTo && ranges.some((t) => t.id === v.relativeTo && depends(t)))
          return (
            <div className="list" key={r.id}>
              <label>
                {r.id}
                <input
                  aria-label={r.id + ' 이름'}
                  value={r.label}
                  onChange={(e) => update({ label: e.target.value })}
                />
              </label>
              {r.id !== 'primary' && (
                <label>
                  기준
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
                          {t.label}
                        </option>
                      ))}
                  </select>
                </label>
              )}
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
              <button onClick={() => add(r)}>기간 복제</button>
              {r.id !== 'primary' && (
                <button
                  disabled={used}
                  title={used ? '연결된 배치와 기간을 먼저 변경하세요' : ''}
                  onClick={() => save(ranges.filter((t) => t !== r))}
                >
                  기간 삭제
                </button>
              )}
            </div>
          )
        })}
        <button onClick={() => add()}>＋ 기간 추가</button>
      </details>
    )
  }
  if (ranges.length < 2) return null
  const chart = b.chart ? draft.charts[b.chart] : undefined
  if (
    !chart &&
    !(item.kind === 'filters' && b.field === session.datasets[b.dataset || '']?.dateField)
  )
    return null
  const id = b.rangeId || 'primary'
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
              {r.label}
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
                  {r.label}
                </option>
              ))}
          </select>
        </label>
      )}
    </>
  )
}
