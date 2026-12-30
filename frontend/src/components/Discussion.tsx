import { createContext, useContext, useEffect, useState, useRef } from 'react'
import { AccountContext } from '../Profile'
import { api } from '../api'
import { compareRange, shift } from '../utils/date'
import type { Config, Definition } from '../types'
import type { Job } from './usePanelData'
import Modal from './Modal'
import './discussion.css'

type Span = { start: string; end: string }
type Thread = Span & {
  id: string
  chart: string
  tag: string
  resolved: boolean
  manage: boolean
  count: number
}
type Snapshot = (Job['selection'] & { days?: number; fixed?: Definition['filters'] })[]
type Post = {
  author: string
  body: string
  mention: string
  created: string
  snapshot: Snapshot
}
type Page = { threads: Thread[]; focus?: string; posts?: Post[] }
type Target = { key: string; id?: string }
export const DiscussionContext = createContext<{
  threads: Thread[]
  open: (id?: string) => void
} | null>(null)

export function useDiscussion(config: Config, jobs: Job[]) {
  const { enabled } = useContext(AccountContext)
  const [target, select] = useState<Target | undefined>(() => {
    const id = new URLSearchParams(location.search)
      .get('discussion.thread')
      ?.match(/^\d+$/)?.[0]
    return id ? { key: '', id } : undefined
  })
  const [page, set] = useState<Page>({ threads: [] })
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const serial = useRef(0)
  const path = 'notifications?discussion=' + encodeURIComponent(config.dashboard.id)
  async function load(next?: Target, body?: unknown) {
    const token = ++serial.current
    wait(true)
    fail('')
    if (!body) select(next)
    try {
      const data = await api<Page>(path + (next?.id ? '&thread=' + next.id : ''), body)
      if (token !== serial.current) return
      set(data)
      if (next) {
        const t = data.threads.find((t) => t.id === data.focus)
        const key =
          jobs.find((j) => j.key === next.key && (!t || j.chart === t.chart))?.key ??
          jobs.find((j) => j.chart === t?.chart)?.key ??
          ''
        select({ key, id: data.focus || undefined })
        if (next.id && !t) fail('이 대화를 열 수 없습니다.')
        return true
      }
    } catch {
      if (token !== serial.current) return
      if (!body) set({ threads: [] })
      fail('대화를 처리할 수 없습니다. 대시보드 접근 권한과 담당자 이메일을 확인하세요.')
    } finally {
      if (token === serial.current) wait(false)
    }
  }
  useEffect(() => {
    if (!enabled) return
    void load(target)
    function refresh() {
      if (!document.hidden && !target) void load()
    }
    window.addEventListener('focus', refresh)
    return () => {
      serial.current++
      window.removeEventListener('focus', refresh)
    }
  }, [enabled, path, !!target])
  const choices = jobs.filter((j) => !j.key.endsWith(':compare'))
  const first = choices.find((j) => config.charts[j.chart].type === 'line') ?? choices[0]
  const job = choices.find((j) => j.key === target?.key) ?? first
  function open(key: string, id?: string) {
    const next = { key, id }
    if (!target) select(next)
    else void load(next)
  }
  if (!enabled || !job) return {}
  return {
    button: (
      <button onClick={() => open(first.key)}>
        차트 댓글
        {page.threads.some((t) => !t.resolved)
          ? ' · ' + page.threads.filter((t) => !t.resolved).length
          : ''}
      </button>
    ),
    context: (key: string, chart: string) => ({
      threads: page.threads.filter((t) => t.chart === chart),
      open: (id?: string) => open(key, id),
    }),
    dialog: target && (
      <Discussion
        key={target.key + '-' + target.id}
        {...{ config, job, jobs, choices, page, busy, error, open }}
        focus={target.id}
        close={() => select(undefined)}
        send={(action, note) => load(target, { action, note })}
      />
    ),
  }
}
function spanText(s: Span) {
  return s.start === s.end ? s.start : s.start + ' – ' + s.end
}
function condition(config: Config, snapshot: Snapshot) {
  return snapshot
    .map((s, i) => {
      const effective = s.days
        ? { start: shift(s.dateRange.end, 1 - s.days), end: s.dateRange.end }
        : s.dateRange
      const parts = [(i ? '비교 ' : '') + spanText(effective)]
      for (const f of s.fixed ?? [])
        parts.push('차트 ' + f.field + ' ' + f.operator + ' · ' + f.value.join(', '))
      if (s.batch != null) parts.push('배치 ' + s.batch)
      for (const [id, values] of Object.entries(s.filters ?? {}).sort()) {
        const f = config.dashboard.filters.find((f) => f.id === id)
        if (values?.length)
          parts.push(
            ((f && config.datasets[f.dataset]?.dimensions[f.field]?.label) || id) +
              ' · ' +
              values.join(', '),
          )
      }
      for (const pick of s.cross ?? [])
        for (const [key, v] of Object.entries(pick.fields ?? {}))
          parts.push('교차 필터 ' + key + ' · ' + v.join(', '))
      return parts.join(' / ')
    })
    .join('\n')
}
function Discussion({
  config,
  job,
  jobs,
  choices,
  page,
  busy,
  error,
  open,
  focus,
  close,
  send,
}: {
  config: Config
  job: Job
  jobs: Job[]
  choices: Job[]
  page: Page
  busy: boolean
  error: string
  focus?: string
  open: (key: string, id?: string) => void
  close: () => void
  send: (action: string, note: object) => Promise<boolean | undefined>
}) {
  const t = page.focus === focus ? page.threads.find((t) => t.id === focus) : undefined
  const chart = config.charts[job.chart]
  const range = job.selection.dateRange
  const start = chart.timeRange?.days
    ? shift(range.end, 1 - chart.timeRange.days)
    : range.start
  const [body, text] = useState('')
  const [mention, assign] = useState('')
  const [all, expand] = useState(false)
  const [from, setFrom] = useState(start)
  const [to, setTo] = useState(range.end)
  function capture(j: Job) {
    const filters = Object.fromEntries(
      config.dashboard.filters
        .filter((f) => !f.scope?.length || f.scope.includes(j.chart))
        .map((f) => [f.id, j.selection.filters[f.id] ?? []]),
    )
    return { ...j.selection, filters, fixed: chart.filters, days: chart.timeRange?.days }
  }
  const snapshot: Snapshot = [capture(job)]
  const paired = jobs.find((j) => j.key === job.key + ':compare')
  const prior = job.choice && compareRange(range, job.choice)
  if (paired) snapshot.push(capture(paired))
  else if (prior) snapshot.push({ ...capture(job), dateRange: prior, filters: {}, cross: [] })
  const current = condition(config, snapshot)
  const threads = page.threads.filter((v) => all || v.chart === job.chart)
  const title = (id: string) =>
    config.charts[id]?.title ||
    config.datasets[config.charts[id]?.dataset]?.metrics[config.charts[id]?.metric]?.label ||
    id
  return (
    <Modal className="analysisDialog discussion" aria-label="차트 댓글" onClose={close}>
      <div className="analysisHead">
        <h2>차트 댓글</h2>
        <button onClick={close}>닫기</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {focus && !t ? (
        <p>{busy ? '대화를 불러오는 중…' : '대화를 찾을 수 없습니다.'}</p>
      ) : (
        <>
          {t ? (
            <div className="discussionRow">
              <button onClick={() => open(job.key)}>‹ 목록</button>
              <strong>
                {t.tag} · {spanText(t)}
              </strong>
              {t.manage ? (
                <button
                  disabled={busy}
                  onClick={() => send(t.resolved ? 'reopen' : 'resolve', {})}
                >
                  {t.resolved ? '다시 열기' : '해결'}
                </button>
              ) : (
                t.resolved && '해결됨'
              )}
            </div>
          ) : (
            <select
              aria-label="댓글 차트"
              value={job.key}
              onChange={(e) => open(e.target.value)}
            >
              {choices.map((j) => (
                <option key={j.key} value={j.key}>
                  {title(j.chart)}
                  {choices.filter((k) => k.chart === j.chart).length > 1
                    ? ' · ' + spanText(j.selection.dateRange)
                    : ''}
                </option>
              ))}
            </select>
          )}
          <div className="discussionView">
            <b>현재 조건 · {title(job.chart)}</b>
            <small>{current}</small>
          </div>
          {t &&
            page.posts?.map((p, i) => (
              <div className="discussionPost" key={i}>
                <b>{p.author}</b> <small>{new Date(p.created).toLocaleString('ko-KR')}</small>
                <p>
                  {p.mention && <strong>@{p.mention} </strong>}
                  {p.body}
                </p>
                <details open={condition(config, p.snapshot) !== current}>
                  <summary>
                    작성 당시 조건 ·{' '}
                    {condition(config, p.snapshot) === current ? '현재와 같음' : '현재와 다름'}
                  </summary>
                  <small>{condition(config, p.snapshot)}</small>
                </details>
              </div>
            ))}
          {t?.resolved ? (
            <p>해결된 대화입니다.</p>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                const fields = new FormData(e.currentTarget)
                const ok = await send(t ? 'reply' : 'comment', {
                  chart: job.chart,
                  body,
                  mention,
                  snapshot,
                  ...Object.fromEntries(fields),
                })
                if (ok) {
                  text('')
                  assign('')
                }
              }}
            >
              {!t && (
                <div className="discussionDates">
                  <label>
                    주석
                    <select name="tag">
                      {['행사', '품절', '가격 변경', '메모'].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    시작일
                    <input
                      type="date"
                      name="start"
                      required
                      value={from}
                      onChange={(e) => setFrom(e.target.value)}
                    />
                  </label>
                  <label>
                    종료일
                    <input
                      type="date"
                      name="end"
                      required
                      value={to}
                      min={from}
                      onChange={(e) => setTo(e.target.value)}
                    />
                  </label>
                </div>
              )}
              <textarea
                aria-label={t ? '답글' : '댓글'}
                placeholder={t ? '답글 작성' : '이 기간에 어떤 일이 있었나요?'}
                required
                maxLength={2000}
                value={body}
                onChange={(e) => text(e.target.value)}
              />
              <div className="discussionRow">
                <input
                  type="email"
                  aria-label="담당자 이메일"
                  placeholder="@ 담당자 이메일 (선택)"
                  value={mention}
                  onChange={(e) => assign(e.target.value)}
                />
                <button className="primary" disabled={busy || !body.trim()}>
                  {t ? '답글 등록' : '댓글 등록'}
                </button>
              </div>
              <small>대시보드를 볼 수 있는 사람에게 댓글과 현재 조회 조건이 공개됩니다.</small>
            </form>
          )}
          {!t && (
            <>
              <div className="discussionRow">
                <b>대화 {threads.length}</b>
                <button onClick={() => expand(!all)}>
                  {all ? '선택한 차트만' : '모든 차트 보기'}
                </button>
              </div>
              {threads.map((v) => (
                <button
                  className="discussionItem"
                  key={v.id}
                  onClick={() => open(v.chart === job.chart ? job.key : '', v.id)}
                >
                  {v.tag} · {spanText(v)}
                  <small>
                    {title(v.chart)} · 댓글 {v.count} · {v.resolved ? '해결됨' : '진행 중'}
                  </small>
                </button>
              ))}
            </>
          )}
        </>
      )}
    </Modal>
  )
}
