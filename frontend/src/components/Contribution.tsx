import { useContext, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Row, Dataset, Definition } from '../types'
import { api } from '../api'
import { contribution } from '../utils/analysis'
import { joinRows } from '../utils/periodComparison'
import { format } from '../utils/format'
import { groups, type Step } from '../utils/explore'
import CsvExport, { ExportContext } from './CsvExport'
import Explore from './Explore'

type Props = {
  c: Definition
  d: Dataset
  sides: Row[][]
  metrics: string[]
  labels: string[]
  initial: { metric: string; row?: Row }
}

export function Contribution({ c, d, sides, metrics, labels, initial }: Props) {
  const context = useContext(ExportContext)?.details
  const [metric, select] = useState(initial.metric)
  const [group, choose] = useState('')
  const [limit, expand] = useState(5)
  const [pick, drill] = useState<{ path: Step[]; side: number }>()
  const [loaded, set] = useState<{ key: string; rows?: Row[][] }>()
  const [attempt, retry] = useState(0)
  const fields = group ? [group] : c.rows
  const choices = context
    ? groups(context.config, c, []).filter((k) => k && d.dimensions[k])
    : []
  const jobs = context?.paired ? [context.job, context.paired] : []
  const payload = JSON.stringify(
    jobs.map((j) => ({
      ...j.selection,
      dashboard: context!.config.dashboard.id,
      charts: [j.chart],
      group,
      path: [],
      breakdown: true,
    })),
  )
  const key = payload + ':' + attempt
  useEffect(() => {
    if (!group) return
    const abort = new AbortController()
    const requests: object[] = JSON.parse(payload)
    Promise.all(requests.map((body) => api<{ rows: Row[] }>('drill', body, abort.signal)))
      .then((values) => {
        if (!abort.signal.aborted) set({ key, rows: values.map((value) => value.rows) })
      })
      .catch(() => {
        if (!abort.signal.aborted) set({ key })
      })
    return () => abort.abort()
  }, [group, payload, key])
  const data = group ? (loaded?.key === key ? loaded.rows : undefined) : sides
  const title = (row: Row) => fields.map((k) => row[k] ?? '—').join(' / ')
  const totals = data?.map((rows) => rows.find((row) => row._depth === 0))
  const result =
    data &&
    totals &&
    contribution(
      joinRows(fields, data[0], data[1], metric, 0),
      metric,
      totals[0],
      totals[1],
      limit,
      group ? undefined : initial.row,
    )
  function table(r: NonNullable<typeof result>) {
    const { entries, selected, remaining, remainder: rest } = r
    const max = Math.max(1, ...entries.map((x) => Math.abs(x.delta)))
    const amount = (n: number, delta = false) =>
      (delta && n > 0 ? '+' : '') +
      format(n, d.metrics[metric].format, c.decimals, c.columnStyles?.[metric])
    const values = (item: typeof rest, f: boolean) =>
      f
        ? [amount(item.current), amount(item.previous), amount(item.delta, true)]
        : [item.current, item.previous, item.delta]
    const headers = [
      fields.map((k) => d.dimensions[k].label).join(' / '),
      ...labels,
      d.metrics[metric].label + ' 차이',
    ]
    const extra = remaining > 0 || r.unmatched
    return (
      <>
        <CsvExport
          headers={[headers[0], '구분', ...headers.slice(1)]}
          count={entries.length + Number(extra)}
          row={(i, f) => {
            const item = entries[i]
            return item
              ? [title(item.row), item.state, ...values(item, f)]
              : ['나머지', '', ...values(rest, f)]
          }}
          total={(f) => ['전체 합계', '', ...values({ ...r, delta: r.total }, f)]}
          note="증가·감소 상위 항목과 나머지"
        />
        <div className="bridgeSummary">
          <strong>전체 차이 {amount(r.total, true)}</strong>
          <span>증가·감소 각 상위 {limit}개</span>
          {r.expandable && limit < 100 && (
            <button onClick={() => expand(limit === 5 ? 20 : 100)}>더 보기</button>
          )}
        </div>
        <small>
          신규·이탈은 한쪽에만 있는 항목입니다. 밑줄 친 금액을 선택하면 해당 기간을
          드릴다운합니다.
        </small>
        <div className="bridgeScroll">
          <table>
            <thead>
              <tr>
                {headers.map((label, i) => (
                  <th key={i}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map((item, i) => {
                const path = fields.map((field) => ({
                  field,
                  value: String(item.row[field] ?? ''),
                }))
                const canDrill =
                  context &&
                  path.length < 8 &&
                  path.every((s) => s.value) &&
                  choices.some((k) => !fields.includes(k))
                return (
                  <tr key={i} data-selected={item === selected}>
                    <td title={title(item.row)}>
                      {item.state && <em>{item.state}</em>}
                      {title(item.row)}
                    </td>
                    {[item.current, item.previous].map((n, side) => {
                      const missing = item.state === (side ? '신규' : '이탈')
                      return (
                        <td key={side}>
                          {canDrill && !missing ? (
                            <button
                              className="deltaLink"
                              title={title(item.row) + ' · ' + labels[side] + ' 드릴다운'}
                              onClick={() => drill({ side, path })}
                            >
                              {amount(n)}
                            </button>
                          ) : (
                            amount(n)
                          )}
                        </td>
                      )
                    })}
                    <td
                      className="bridgeDelta"
                      style={{
                        color:
                          item.delta > 0
                            ? 'var(--increase,#bf3636)'
                            : item.delta < 0
                              ? 'var(--decrease,#285ec3)'
                              : undefined,
                      }}
                    >
                      <i style={{ width: (Math.abs(item.delta) / max) * 100 + '%' }} />
                      {amount(item.delta, true)}
                    </td>
                  </tr>
                )
              })}
              {extra && (
                <tr>
                  <td>나머지 {remaining ? remaining + '개' : '조정액'}</td>
                  {values(rest, true).map((v, i) => (
                    <td key={i}>{v}</td>
                  ))}
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td>전체 합계</td>
                {values({ ...r, delta: r.total }, true).map((v, i) => (
                  <td key={i}>{v}</td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        {r.unmatched && (
          <small>세부 값 누락 또는 합계 불일치로 차액을 나머지에 포함했습니다.</small>
        )}
      </>
    )
  }
  return (
    <div className="contribution">
      <div className="analysisLine">
        <select
          aria-label="기여도 지표"
          value={metric}
          onChange={(e) => select(e.target.value)}
        >
          {metrics.map((k) => (
            <option key={k} value={k}>
              {d.metrics[k].label}
            </option>
          ))}
        </select>
        {jobs.length > 0 && (
          <select
            aria-label="기여도 분석 기준"
            value={group}
            onChange={(e) => {
              choose(e.target.value)
              expand(5)
            }}
          >
            <option value="">{c.rows.map((k) => d.dimensions[k].label).join(' / ')}</option>
            {choices
              .filter((k) => c.rows.length !== 1 || k !== c.rows[0])
              .map((k) => (
                <option key={k} value={k}>
                  {d.dimensions[k].label}
                </option>
              ))}
          </select>
        )}
      </div>
      {!data ? (
        loaded?.key === key ? (
          <p role="alert">
            기여도 조회 실패 <button onClick={() => retry(attempt + 1)}>다시 시도</button>
          </p>
        ) : (
          <p role="status">두 기간 집계 중…</p>
        )
      ) : result && totals?.some((t) => t?.[metric] != null) ? (
        table(result)
      ) : (
        <p>전체 합계를 확인할 수 없습니다.</p>
      )}
      {pick &&
        context &&
        createPortal(
          <Explore
            config={context.config}
            sel={jobs[pick.side].selection}
            pick={{ chart: { ...c, id: context.job.chart }, step: pick.path[0] }}
            breakdown={{ path: pick.path, period: labels[pick.side] }}
            close={() => drill(undefined)}
          />,
          document.body,
        )}
    </div>
  )
}
