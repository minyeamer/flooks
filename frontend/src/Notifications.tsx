import { useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { filterParam } from './utils/analysis'
import { api } from './api'
import Modal from './components/Modal'
import './notifications.css'

type Brief = {
  chart: string
  day: string
  filters: Record<string, string[]>
  value?: number
  previous?: number
  reason?: string
  changes?: { label: string; delta: number }[]
  label: string
  group: string
  format: string
}
type Notice = {
  thread?: string
  briefing?: Brief
  id: string
  kind: string
  scope?: string
  title?: string
  requester?: string
  signup: boolean
  level: number
  createdAt: string
  readAt: string | null
}
type Page = { items: Notice[]; next: string }
type Rule = { scope: string; kind: string; threshold: number }
type Settings = { options: Record<string, { title: string; type: string }>; rules: Rule[] }
const kinds: Record<string, string> = {
  comment: '새 차트 댓글',
  mention: '차트 댓글에 언급됨',
  reply: '차트 답글',
  resolve: '차트 대화 해결',
  reopen: '차트 대화 재개',
  briefing: '개인 브리핑',
  request: '권한 요청',
  approve: '권한 요청 승인',
  reject: '권한 요청 거절',
  grant: '권한 변경',
  remove: '권한 회수',
  transfer: '소유권 이전',
  freshness: '수집 지연',
  freshness_recovered: '수집 정상화',
  failure: '조회 실패',
  below: '목표 미달',
  stale: '데이터 갱신 지연',
  failure_recovered: '조회 복구',
  below_recovered: '목표 달성',
  stale_recovered: '데이터 갱신 정상화',
}
function description(n: Notice) {
  const signup: Record<string, string> = {
    request: '가입 승인 요청',
    approve: '가입 승인',
    reject: '가입 거절',
  }
  const label = (n.signup && signup[n.kind]) || kinds[n.kind]
  return label + (n.level ? ' · ' + ['', '뷰어', '편집자', '관리자', '소유자'][n.level] : '')
}
function BriefBody({ b }: { b: Brief }) {
  const num = (x: number, signed = false) =>
    (signed && x > 0 ? '+' : '') +
    (b.format === 'percent'
      ? (100 * x).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + (signed ? '%p' : '%')
      : x.toLocaleString('ko-KR'))
  return (
    <span className="briefBody">
      {[
        b.day + ' · ' + b.label,
        b.reason ??
          (b.value != null
            ? num(b.value) +
              (b.previous != null
                ? '  (전일 대비 ' + num(b.value - b.previous, true) + ')'
                : '')
            : ''),
        ...(b.changes?.length
          ? [
              b.group + ' 변동 상위',
              ...b.changes.map((item) => item.label + '  ' + num(item.delta, true)),
            ]
          : []),
      ].join('\n')}
    </span>
  )
}
function link(n: Notice) {
  if (!n.scope) return
  const [kind, id] = n.scope.split('/')
  if (n.thread) return '?dashboard=' + encodeURIComponent(id) + '&discussion.thread=' + n.thread
  if (n.briefing) {
    const { day, filters } = n.briefing
    const p = new URLSearchParams({ dashboard: id, start: day, end: day })
    for (const [k, values] of Object.entries(filters))
      for (const v of values.length ? values : ['']) p.append(filterParam(k), v)
    return '?' + p
  }
  if (n.kind === 'request' || kind === 'group')
    return '?home=access&target=' + encodeURIComponent(n.scope)
  if (kind === 'report') return '?report=' + encodeURIComponent(id)
  return kind === 'dashboard'
    ? '?dashboard=' + encodeURIComponent(id)
    : '?home=' + kind + '&id=' + encodeURIComponent(id)
}

export default function Notifications() {
  const [unread, count] = useState(0),
    [open, setOpen] = useState(false),
    [rules, settings] = useState(false)
  const [page, setPage] = useState<Page>(),
    [history, pages] = useState<string[]>([])
  const [tick, refresh] = useState(0),
    [failed, fail] = useState(false),
    [busy, wait] = useState(false)
  const channel = useRef<BroadcastChannel | null>(null)
  const cursor = history.at(-1) || ''
  useEffect(() => {
    const wake = () => {
      if (!document.hidden) refresh((x) => x + 1)
    }
    const timer = setInterval(wake, 30000)
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel('flooks-notifications')
      channel.current.onmessage = () => refresh((x) => x + 1)
    }
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
      channel.current?.close()
    }
  }, [])
  useEffect(() => {
    const a = new AbortController()
    api<{ unread: number }>('notifications?count', undefined, a.signal)
      .then((v) => count(v.unread))
      .catch(() => {
        if (!a.signal.aborted) count(0)
      })
    if (open && !rules)
      api<Page>('notifications?before=' + cursor, undefined, a.signal)
        .then((v) => {
          setPage(v)
          fail(false)
        })
        .catch(() => {
          if (!a.signal.aborted) {
            fail(true)
            setPage(undefined)
          }
        })
    return () => a.abort()
  }, [open, rules, cursor, tick])
  async function mark(id?: string, navigate = false) {
    wait(true)
    try {
      const result = await api<Page>(
        'notifications',
        id ? { action: 'read', id } : { action: 'all' },
      )
      channel.current?.postMessage('refresh')
      refresh((x) => x + 1)
      const href = navigate && link(result.items[0])
      if (href) location.assign(href)
    } catch {
      setPage(undefined)
      fail(true)
    } finally {
      wait(false)
    }
  }
  function move(to: string[]) {
    pages(to)
    setPage(undefined)
  }
  function close() {
    setOpen(false)
    settings(false)
    move([])
    fail(false)
  }
  return (
    <>
      <button
        type="button"
        className="bell"
        aria-label={'알림 · 읽지 않음 ' + unread + '개'}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M18.5 9a6.5 6.5 0 0 0-13 0c0 5-2.5 6-2.5 8h18c0-2-2.5-3-2.5-8M10 20a2.3 2.3 0 0 0 4 0" />
        </svg>
        {unread > 0 && <span>{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open &&
        createPortal(
          <Modal className="explore inbox" aria-label="알림" onCancel={close}>
            <div className="exploreHead">
              <h2>알림 · {unread}</h2>
              <button onClick={close} aria-label="알림 닫기">
                ✕
              </button>
            </div>
            <div className="inboxTools">
              <button aria-pressed={!rules} onClick={() => settings(false)}>
                받은 알림
              </button>
              <button
                aria-pressed={rules}
                onClick={() => {
                  settings(true)
                  move([])
                }}
              >
                구독 설정
              </button>
              {!rules && (
                <button disabled={!unread || busy} onClick={() => mark()}>
                  모두 읽음
                </button>
              )}
            </div>
            {rules ? (
              <Subscriptions />
            ) : failed ? (
              <p role="alert">
                알림을 불러오지 못했습니다.{' '}
                <button onClick={() => refresh((x) => x + 1)}>다시 시도</button>
              </p>
            ) : !page ? (
              <p>조회 중…</p>
            ) : (
              <>
                {!page.items.length && <p>받은 알림이 없습니다.</p>}
                {page.items.map((n) => (
                  <div className="inboxItem" key={n.id} data-new={!n.readAt}>
                    <button
                      className="inboxTarget"
                      disabled={busy || (!n.scope && !!n.readAt)}
                      onClick={() => mark(n.id, true)}
                    >
                      <strong>{description(n)}</strong>
                      {n.requester && <span>{n.requester}</span>}
                      <span>
                        {n.scope
                          ? (n.signup ? '기본 그룹' : n.title || n.scope) + ' ↗'
                          : '현재 접근할 수 없는 항목'}
                      </span>
                      {n.briefing && <BriefBody b={n.briefing} />}
                      <time>{new Date(n.createdAt).toLocaleString('ko-KR')}</time>
                    </button>
                    {!n.readAt && (
                      <button disabled={busy} onClick={() => mark(n.id)}>
                        읽음
                      </button>
                    )}
                  </div>
                ))}
                <div className="inboxTools">
                  {cursor && <button onClick={() => move(history.slice(0, -1))}>이전</button>}
                  {page.next && (
                    <button onClick={() => move([...history, page.next])}>다음</button>
                  )}
                </div>
              </>
            )}
          </Modal>,
          document.body,
        )}
    </>
  )
}

function Subscriptions() {
  const [data, set] = useState<Settings>(),
    [scope, choose] = useState(''),
    [kind, select] = useState('failure'),
    [threshold, value] = useState('')
  const [error, fail] = useState(false),
    [busy, wait] = useState(false)
  async function load(body?: object) {
    wait(true)
    fail(false)
    try {
      if (body) await api('notifications', body)
      set(await api<Settings>('notifications?rules'))
    } catch {
      fail(true)
      set(undefined)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  if (error)
    return (
      <p role="alert">
        구독 설정을 확인할 수 없습니다. <button onClick={() => load()}>다시 시도</button>
      </p>
    )
  if (!data) return <p>조회 중…</p>
  const extra = data.options[scope]?.type
  const numeric = kind === 'below' || kind === 'stale'
  return (
    <>
      <p>
        직접 대시보드를 조회할 때 적용한 필터와 기간을 기준으로 확인합니다. 상태가 바뀔 때만
        알리고 정상 복구도 알려드립니다.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void load({
            action: 'subscribe',
            scope,
            kind,
            threshold: numeric ? Number(threshold) : 0,
          })
        }}
      >
        <label>
          알림 대상
          <select
            required
            value={scope}
            onChange={(e) => {
              choose(e.target.value)
              select(e.target.value.startsWith('dataset/') ? 'freshness' : 'failure')
              value('')
            }}
          >
            <option value="">차트 또는 데이터셋 선택</option>
            {Object.entries(data.options).map(([key, v]) => (
              <option key={key} value={key}>
                {v.type === 'freshness' ? '데이터셋 · ' : ''}
                {v.title} · {key.split('/')[1]}
              </option>
            ))}
          </select>
        </label>
        <label>
          조건
          <select
            value={kind}
            onChange={(e) => {
              select(e.target.value)
              value('')
            }}
          >
            {extra !== 'freshness' && <option value="failure">조회 실패</option>}
            {extra && <option value={extra}>{kinds[extra]}</option>}
          </select>
        </label>
        {numeric && (
          <label>
            {kind === 'below' ? '목표값 미만 (원본 단위)' : '오늘 기준 경과 일수 초과'}
            <input
              required
              type="number"
              step={kind === 'below' ? 'any' : 1}
              min={kind === 'stale' ? 0 : undefined}
              max={kind === 'stale' ? 3650 : undefined}
              value={threshold}
              onChange={(e) => value(e.target.value)}
            />
          </label>
        )}
        <button className="primary" disabled={busy || !scope}>
          구독 저장
        </button>
      </form>
      {data.rules.map((r) => (
        <div className="inboxItem" key={r.scope + r.kind}>
          <div>
            {data.options[r.scope].title} · {r.scope.split('/')[1]}
            <br />
            {kinds[r.kind]}{' '}
            {r.kind === 'failure' || r.kind === 'freshness'
              ? ''
              : r.threshold + (r.kind === 'stale' ? '일' : '')}
          </div>
          <button disabled={busy} onClick={() => load({ ...r, action: 'unsubscribe' })}>
            해제
          </button>
        </div>
      ))}
    </>
  )
}
