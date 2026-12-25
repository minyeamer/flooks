import Notifications from './Notifications'
import { createContext, useContext, useEffect, useState, useRef } from 'react'
import { api } from './api'
import './theme.css'

export type Session = {
  enabled: boolean
  user?: { email: string; role: string }
  mfa?: boolean
  forced?: boolean
  level?: number
}
export const AccountContext = createContext<Session>({ enabled: false })
export const roles = ['접근 없음', '뷰어', '편집자', '관리자', '소유자']
const media = matchMedia('(prefers-color-scheme: dark)')
function update() {
  const setting = localStorage.getItem('flooks.theme') || 'system'
  document.documentElement.dataset.theme =
    setting === 'system' ? (media.matches ? 'dark' : 'light') : setting
}
update()
media.addEventListener('change', update)
window.addEventListener('storage', update)
export function Appearance() {
  const [mode, set] = useState(localStorage.getItem('flooks.theme') || 'system')
  return (
    <select
      className="appearance"
      aria-label="화면 테마"
      value={mode}
      onChange={(e) => {
        localStorage.setItem('flooks.theme', e.target.value)
        set(e.target.value)
        update()
      }}
    >
      <option value="system">시스템 설정</option>
      <option value="light">라이트</option>
      <option value="dark">다크</option>
    </select>
  )
}
export function Profile() {
  const s = useContext(AccountContext)
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) ref.current.open = false
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.open) {
        ref.current.open = false
        ref.current.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  const email = s.user?.email
  return (
    <>
      {email && <Notifications key={email} />}
      <details ref={ref} className="profile">
        <summary aria-label="사용자 프로필">{email?.[0]?.toUpperCase() || 'F'}</summary>
        <div>
          <strong>{email || '로컬 모드'}</strong>
          {email && (
            <>
              <small>기본 그룹 · {roles[s.level || 0]}</small>
              <a href="?home=account">계정 설정</a>
              <a href="?home=access">관리자 페이지 · 그룹 및 권한</a>
            </>
          )}
          <label>
            화면 테마 <Appearance />
          </label>
          {email && (
            <button
              onClick={async () => {
                await api('auth/logout', {})
                location.replace('/')
              }}
            >
              로그아웃
            </button>
          )}
        </div>
      </details>
    </>
  )
}
