import CsvExport, { metricCell } from './CsvExport'
import Modal from './Modal'
import { createContext, useContext, useEffect, useState } from 'react'
import type { Config, Definition, Selection, Row } from '../types'
import { api } from '../api'
import { format } from '../utils/format'
import { groups, type PickValue, type Step } from '../utils/explore'
import './explore.css'

export const ExploreContext = createContext<((pick: PickValue) => void) | null>(null)

export function Dimension({
  chart,
  field,
  value,
  children,
}: {
  chart: Definition
  field: string
  children: React.ReactNode
  value: Row[string]
}) {
  const pick = useContext(ExploreContext)
  if (!pick || value == null || value === '') return <>{children}</>
  return (
    <button
      type="button"
      className="exploreValue"
      title={String(value) + ' · 교차 필터 및 드릴다운'}
      onClick={() => pick({ chart, step: { field, value: String(value) } })}
    >
      {children}
    </button>
  )
}

export default function Explore({
  config,
  sel,
  pick,
  close,
  apply,
  breakdown,
}: {
  config: Config
  sel: Selection
  pick: PickValue
  close: () => void
  apply?: () => void
  breakdown?: { path: Step[]; period: string }
}) {
  const { chart: c, step } = pick
  const ds = config.datasets[c.dataset]
  const metrics = c.type === 'line' ? [c.y] : c.metrics
  const [path, setPath] = useState<Step[]>(breakdown?.path ?? [step])
  const [group, choose] = useState('')
  const [result, show] = useState<{ rows: Row[]; more: boolean }>()
  const [error, fail] = useState('')
  const label = (r: Row) => format(r[group], 'text', null, c.columnStyles?.[group], '—')
  const fields = groups(config, c, path)
  useEffect(() => {
    if (!group) return
    const abort = new AbortController()
    api<{ rows: Row[]; more: boolean }>(
      'drill',
      {
        ...sel,
        dashboard: config.dashboard.id,
        charts: [c.id],
        group,
        path,
        breakdown: breakdown ? true : undefined,
      },
      abort.signal,
    )
      .then((v) => {
        if (!abort.signal.aborted) show(v)
      })
      .catch(() => {
        if (!abort.signal.aborted)
          fail('상세 데이터를 조회하지 못했습니다. 다른 기준을 선택하거나 다시 시도하세요.')
      })
    return () => abort.abort()
  }, [group, path])
  function move(steps: Step[], field = '') {
    show(undefined)
    fail('')
    setPath(steps)
    choose(field)
  }
  return (
    <Modal className="explore" aria-label="교차 필터 및 드릴다운" onCancel={close}>
      <div className="exploreHead">
        <h2>{c.title || ds.name}</h2>
        <button onClick={close} aria-label="닫기">
          ✕
        </button>
      </div>
      {breakdown && (
        <p>
          {breakdown.period} · {sel.dateRange.start} – {sel.dateRange.end}
        </p>
      )}
      <div className="explorePath">
        {path.map((s, i) => (
          <button
            key={s.field}
            disabled={i === path.length - 1}
            onClick={() => move(path.slice(0, i + 1), path[i + 1].field)}
          >
            {ds.dimensions[s.field].label} · {s.value}
          </button>
        ))}
      </div>
      {apply && path.length === 1 && (
        <button className="primary" onClick={apply}>
          교차 선택 전환
        </button>
      )}
      {path.length > 1 && (
        <button onClick={() => move(path.slice(0, -1), path.at(-1)!.field)}>← 이전 단계</button>
      )}
      {path.length < 8 && fields.length > 0 ? (
        <label>
          드릴다운
          <select value={group} onChange={(e) => move(path, e.target.value)}>
            <option value="">세부 분석 기준 선택</option>
            {fields.map((k) => (
              <option key={k} value={k}>
                {ds.dimensions[k].label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>마지막 분석 단계입니다.</p>
      )}
      {!!c.timeRange?.days && <p>선택 종료일 기준 최근 {c.timeRange.days}일</p>}
      {error ? (
        <p role="alert">
          {error} <button onClick={() => move([...path], group)}>다시 시도</button>
        </p>
      ) : (
        group &&
        (!result ? (
          <p role="status">조회 중…</p>
        ) : !result.rows.length ? (
          <p>데이터 없음</p>
        ) : (
          <>
            <p>
              {result.more ? '첫 번째 지표 상위 100개' : result.rows.length + '개 항목'}
              {fields.length > 1 && path.length < 8
                ? ' · 항목을 선택하면 더 자세히 볼 수 있습니다.'
                : ''}
            </p>
            <CsvExport
              inline
              target={{
                dashboard: config.dashboard.id,
                chart: c.id,
                title: (c.title || ds.name) + ' 드릴다운',
              }}
              headers={[ds.dimensions[group].label, ...metrics.map((m) => ds.metrics[m].label)]}
              count={result.rows.length}
              row={(i, f) => [
                f ? label(result.rows[i]) : result.rows[i][group],
                ...metrics.map((m) =>
                  metricCell(
                    result.rows[i][m],
                    f,
                    ds.metrics[m].format,
                    c.decimals,
                    c.columnStyles?.[m],
                  ),
                ),
              ]}
              note={result.more ? '첫 번째 지표 상위 100개만 포함합니다.' : undefined}
            />
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>{ds.dimensions[group].label}</th>
                    {metrics.map((m) => (
                      <th className="num" key={m}>
                        {ds.metrics[m].label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r, i) => (
                    <tr key={i}>
                      <td>
                        {r[group] != null &&
                        r[group] !== '' &&
                        fields.length > 1 &&
                        path.length < 8 ? (
                          <button
                            className="exploreValue"
                            onClick={() =>
                              move([...path, { field: group, value: String(r[group]) }])
                            }
                          >
                            {label(r)} ›
                          </button>
                        ) : (
                          label(r)
                        )}
                      </td>
                      {metrics.map((m) => (
                        <td className="num" key={m}>
                          {format(r[m], ds.metrics[m].format, c.decimals, c.columnStyles?.[m])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ))
      )}
    </Modal>
  )
}
