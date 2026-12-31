import CsvExport, { metricCell } from './CsvExport'
import Modal from './Modal'
import { createContext, useContext, useEffect, useState } from 'react'
import type { Config, Definition, Selection, Row } from '../types'
import { api } from '../api'
import { format } from '../utils/format'
import { useDrillHistory } from './useDrillHistory'
import { groups, nextDimension, type PickValue, type Step } from '../utils/explore'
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
  const initial = breakdown?.path ?? [step]
  const guided = !breakdown && c.drillPath?.[0] === step.field
  const { current, move, back, dismiss, depth } = useDrillHistory(
    {
      path: initial,
      group: guided ? nextDimension(c, initial) || '' : '',
    },
    close,
  )
  const { path, group } = current
  const next = guided ? c.drillPath?.[path.length + 1] : undefined
  const [response, show] = useState<{ level: typeof current; rows: Row[]; more: boolean }>()
  const [error, fail] = useState<typeof current>()
  const result = response?.level === current ? response : undefined
  const extra = metrics.filter((k) =>
    config.charts[c.id]?.tableOptions?.optionalMetrics?.includes(k),
  )
  const label = (r: Row) => format(r[group], 'text', null, c.columnStyles?.[group], '—')
  const fields = groups(config, c, path)
  const canAdvance = guided ? !!next : fields.length > 1 && path.length < 8
  const pathLabels = path.map((s) => ds.dimensions[s.field].label + ' · ' + s.value)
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
        optionalMetrics: !breakdown && extra.length ? extra : undefined,
      },
      abort.signal,
    )
      .then((v) => {
        if (!abort.signal.aborted) show({ ...v, level: current })
      })
      .catch(() => {
        if (!abort.signal.aborted) fail(current)
      })
    return () => abort.abort()
  }, [current])
  return (
    <Modal className="explore" aria-label="상세 분석" onCancel={dismiss}>
      <div className="exploreHead">
        <div>
          <small>상세 분석 · {guided ? '지정 경로' : '직접 선택'}</small>
          <h2>{c.title || ds.name}</h2>
        </div>
        <button onClick={dismiss} aria-label="닫기">
          ✕
        </button>
      </div>
      <p>
        {breakdown?.period} {sel.dateRange.start} – {sel.dateRange.end}
        {!!c.timeRange?.days && ' · 종료일 기준 최근 ' + c.timeRange.days + '일'}
      </p>
      <nav className="explorePath" aria-label="상세 분석 경로">
        <button onClick={dismiss}>대시보드</button>
        {pathLabels.map((label, i) => (
          <span key={path[i].field}>
            ›{' '}
            <button
              disabled={i === path.length - 1}
              onClick={() => {
                const count = path.length - 1 - i
                if (count <= depth) back(count)
                else move({ path: path.slice(0, i + 1), group: path[i + 1].field })
              }}
            >
              {label}
            </button>
          </span>
        ))}
      </nav>
      <div className="drillActions">
        {path.length > 1 && (
          <button
            onClick={() =>
              depth ? back() : move({ path: path.slice(0, -1), group: path.at(-1)!.field })
            }
          >
            ← 이전 단계
          </button>
        )}
        {apply && path.length === 1 && (
          <button
            onClick={() => {
              dismiss()
              apply()
            }}
          >
            첫 항목을 교차 필터로 적용
          </button>
        )}
      </div>
      <small>이 창의 분석 조건은 대시보드 필터를 변경하지 않습니다.</small>
      {guided ? (
        <h3>
          {ds.dimensions[group].label}별 상세
          {next && <small>다음 · {ds.dimensions[next].label}</small>}
        </h3>
      ) : path.length < 8 && fields.length > 0 ? (
        <label>
          드릴다운
          <select value={group} onChange={(e) => move({ path, group: e.target.value })}>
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
      {error === current ? (
        <p role="alert">
          상세 데이터를 조회하지 못했습니다.{' '}
          <button onClick={() => move({ path, group })}>다시 시도</button>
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
              {canAdvance ? ' · 항목을 선택하면 더 자세히 볼 수 있습니다.' : ''}
            </p>
            <CsvExport
              inline
              target={{
                dashboard: config.dashboard.id,
                chart: c.id,
                title: ds.dimensions[group].label + ' 세부 내역 · ' + (c.title || ds.name),
              }}
              headers={[
                ...path.map((s) => ds.dimensions[s.field].label),
                ds.dimensions[group].label,
                ...metrics.map((m) => ds.metrics[m].label),
              ]}
              count={result.rows.length}
              row={(i, f) => [
                ...path.map((s) => s.value),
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
              note={
                pathLabels.join(' → ') +
                ' → ' +
                ds.dimensions[group].label +
                (result.more ? ' · 첫 번째 지표 상위 100개만 포함합니다.' : '')
              }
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
                        {r[group] != null && r[group] !== '' && canAdvance ? (
                          <button
                            className="exploreValue"
                            onClick={() =>
                              move({
                                path: [...path, { field: group, value: String(r[group]) }],
                                group: next || '',
                              })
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
