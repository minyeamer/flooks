import { useState, useEffect } from 'react'
import { api } from './api'
import { roles } from './Profile'

type State = {
  owner?: string
  role?: number
  pending?: number
  limits?: Record<string, number>
  force?: boolean
}
type Entry = {
  id: string
  actor: string
  at: string
  action: string
  subject: string
  key: string
  changes: State[]
}
type Page = { events: Entry[]; next: string }
const actions: Record<string, string> = {
  create: '생성',
  delete: '삭제',
  request: '권한 요청',
  reject: '거절',
  grant: '권한 부여',
  shareDashboards: '리포트 대시보드 공유',
  remove: '권한 회수',
  approve: '승인',
  transfer: '소유권 양도',
  force: '2단계 인증 강제',
  limits: '관리 권한 위임',
}
function describe(s: State, action: string, group: boolean) {
  if (action === 'force') return s.force ? '강제' : '선택'
  if (s.limits)
    return Object.entries(s.limits)
      .filter(([k]) => group || k !== 'force')
      .map(([k, n]) => actions[k] + ' ' + roles[n])
      .join(' · ')
  if (s.owner) return s.owner
  const parts = []
  if (s.role) parts.push(roles[s.role])
  if (s.pending) parts.push(roles[s.pending] + ' 요청 중')
  return parts.join(' · ') || '없음'
}
export default function Audit({
  scope,
  all,
  revision,
}: {
  scope: string
  all: boolean
  revision: object
}) {
  const [open, toggle] = useState(false)
  const [global, showAll] = useState(false)
  const [page, setPage] = useState<Page>()
  const [error, fail] = useState(false)
  const [cursor, move] = useState('')
  const [refresh, reload] = useState(0)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const params = new URLSearchParams({ audit: global ? '*' : scope, before: cursor })
    setPage(undefined)
    fail(false)
    api<Page>('access?' + params, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setPage(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [scope, open, global, cursor, revision, refresh])
  return (
    <>
      <button
        aria-expanded={open}
        onClick={() => {
          move('')
          toggle(!open)
        }}
      >
        {open ? '감사 로그 닫기' : '권한 변경 감사 로그'}
      </button>
      {open && (
        <section aria-label="권한 변경 감사 로그">
          <div className="accountRow">
            {all && (
              <select
                aria-label="로그 범위"
                value={global ? 'all' : 'scope'}
                onChange={(e) => {
                  move('')
                  showAll(e.target.value === 'all')
                }}
              >
                <option value="scope">현재 항목</option>
                <option value="all">전체 항목</option>
              </select>
            )}
            <button
              onClick={() => {
                move('')
                reload((n) => n + 1)
              }}
            >
              최신 기록
            </button>
          </div>
          {error ? (
            <p role="alert">기록을 불러오지 못했습니다. 권한을 확인하세요.</p>
          ) : !page ? (
            <p role="status">조회 중…</p>
          ) : !page.events.length ? (
            <p>변경 기록이 없습니다.</p>
          ) : (
            page.events.map((e) => (
              <div className="accountRow entry" key={e.id}>
                <span>
                  <b>{actions[e.action]}</b> · {e.key}
                  <br />
                  <small>
                    {new Date(e.at).toLocaleString('ko-KR')} · {e.actor}
                  </small>
                  <br />
                  {e.subject && (
                    <>
                      대상 {e.subject}
                      <br />
                    </>
                  )}
                  {e.changes
                    .map((s) => describe(s, e.action, e.key.startsWith('group/')))
                    .join(' → ')}
                </span>
              </div>
            ))
          )}
          {page?.next && <button onClick={() => move(page.next)}>이전 기록</button>}
        </section>
      )}
    </>
  )
}
