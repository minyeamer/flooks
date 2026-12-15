import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { link, type Entry } from './library'
import './sharing.css'

type Member = {
  email: string
  role: 'editor' | 'viewer'
  active: boolean
  permission: 'none' | 'view' | 'edit'
}

export default function Sharing({ entry, close }: { entry: Entry; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [users, set] = useState<Member[]>()
  const [busy, wait] = useState(false)
  const [notice, say] = useState('')
  const [error, fail] = useState('')
  const [query, search] = useState('')
  const path = 'sharing/' + encodeURIComponent(entry.id)
  useEffect(() => {
    ref.current?.showModal()
    api<Member[]>(path)
      .then(set)
      .catch((e) => fail(e.message))
  }, [path])
  async function grant(email: string, permission: string) {
    wait(true)
    fail('')
    say('')
    try {
      set(await api<Member[]>(path, { email, permission }))
      say(permission === 'none' ? '접근 권한을 회수했습니다.' : '공유 설정을 저장했습니다.')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const list = users?.filter((u) => u.email.includes(query.trim().toLowerCase()))
  return (
    <dialog
      className="shareBox"
      ref={ref}
      aria-labelledby="shareTitle"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="shareLine">
        <h2 id="shareTitle">{entry.name} 공유</h2>
        <button aria-label="닫기" disabled={busy} onClick={close}>
          ✕
        </button>
      </div>
      <p>관리자는 항상 접근할 수 있습니다. 권한 변경은 즉시 저장됩니다.</p>
      <input
        type="search"
        placeholder="이메일 검색"
        aria-label="이메일 검색"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="shareUsers">
        {!users && !error && '사용자를 불러오는 중…'}
        {list?.length === 0 && (query ? '검색 결과가 없습니다.' : '공유할 사용자가 없습니다.')}
        {list?.map((u) => (
          <div className="shareLine" key={u.email}>
            <div>
              {u.email}
              <small>
                {u.role === 'viewer' ? '조회자' : '편집자'}
                {!u.active && ' · 비활성'}
              </small>
            </div>
            <select
              aria-label={u.email + ' 접근 권한'}
              disabled={busy || (!u.active && u.permission === 'none')}
              value={u.permission}
              onChange={(e) => grant(u.email, e.target.value)}
            >
              <option value="none">접근 불가</option>
              <option disabled={!u.active} value="view">
                보기
              </option>
              {u.role === 'editor' && (
                <option disabled={!u.active} value="edit">
                  편집
                </option>
              )}
            </select>
          </div>
        ))}
      </div>
      <a href="?home=account">사용자 관리 ↗</a>
      <p role="status">{busy ? '저장 중…' : notice}</p>
      {error && <p role="alert">{error}</p>}
      <div className="shareLine">
        <small>링크는 권한이 있는 사용자만 열 수 있습니다.</small>
        <button
          className="primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                new URL(link('dashboard', entry.id), location.href).href,
              )
              say('링크를 복사했습니다.')
            } catch {
              fail('링크를 복사하지 못했습니다.')
            }
          }}
        >
          링크 복사
        </button>
      </div>
    </dialog>
  )
}
