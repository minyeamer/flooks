import { useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import { setAccountStorage } from './home/library'
import './account.css'

const roles = { viewer: '조회자', editor: '편집자', admin: '관리자' }
type User = { email: string; role: keyof typeof roles; active: boolean }
type Session = { enabled: boolean; user?: User }
type Token = { id: number; name: string; expires: string }

export function AuthGate({ children }: { children: (enabled: boolean) => ReactNode }) {
  const [session, set] = useState<Session>()
  const [error, fail] = useState('')
  useEffect(() => {
    api<Session>('auth/session')
      .then((s) => {
        if (s.user) setAccountStorage(s.user.email)
        set(s)
      })
      .catch((e) => fail(e.message))
  }, [])
  if (!session) return <p className="notice">{error || '접속 확인 중…'}</p>
  if (!session.enabled) return children(false)
  if (!session.user) return <Login />
  if (new URLSearchParams(location.search).get('home') === 'account')
    return <Account user={session.user} />
  return children(true)
}

function Login() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [delay, setDelay] = useState(0)
  useEffect(() => {
    if (!delay) return
    const timer = window.setTimeout(() => setDelay(delay - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [delay])
  async function submit(verify: boolean) {
    setBusy(true)
    fail('')
    try {
      await api(verify ? 'auth/verify' : 'auth/code', { email, code })
      if (verify) location.reload()
      else {
        setDelay(60)
        setSent(true)
        setCode('')
      }
    } catch (e) {
      fail(
        verify
          ? '인증코드가 올바르지 않거나 만료되었습니다.'
          : '메일을 요청할 수 없습니다. 이메일과 발송 설정을 확인하세요.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="accounts login">
      <form
        className="accountCard"
        onSubmit={(e) => {
          e.preventDefault()
          submit(sent)
        }}
      >
        <strong>
          <i>F</i> flooks
        </strong>
        <h1>{sent ? '메일함을 확인하세요' : '이메일로 로그인'}</h1>
        <p>
          {sent
            ? '허용된 주소로 발송된 8자리 코드를 5분 이내에 입력하세요.'
            : '등록된 이메일로 일회용 인증코드를 받으세요.'}
        </p>
        <label>
          이메일
          <input
            type="email"
            required
            autoComplete="email"
            placeholder="이메일 주소"
            value={email}
            readOnly={sent}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {sent && (
          <label>
            인증코드
            <input
              autoFocus
              required
              inputMode="numeric"
              pattern="[0-9]{8}"
              maxLength={8}
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="action" disabled={busy}>
          {busy ? '처리 중…' : sent ? '로그인' : '인증코드 받기'}
        </button>
        {sent && (
          <div className="accountRow">
            <button
              disabled={busy}
              type="button"
              onClick={() => {
                setSent(false)
                setCode('')
                fail('')
              }}
            >
              이메일 변경
            </button>
            <button type="button" disabled={busy || delay > 0} onClick={() => submit(false)}>
              {delay ? delay + '초 후 재전송' : '인증코드 재전송'}
            </button>
          </div>
        )}
      </form>
    </div>
  )
}

function Account({ user }: { user: User }) {
  const [users, setUsers] = useState<User[]>([])
  const [tokens, setTokens] = useState<Token[]>([])
  const [secret, setSecret] = useState('')
  const [error, fail] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<User['role']>('viewer')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(action?: () => Promise<void>) {
    fail('')
    setBusy(true)
    try {
      await action?.()
      setTokens(await api<Token[]>('auth/tokens'))
      if (user.role === 'admin') setUsers(await api<User[]>('auth/users'))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    run()
  }, [])
  function save(item: User) {
    const found = users.find((u) => u.email === item.email)
    if (found && !confirm(item.email + ' 계정의 세션과 토큰이 모두 해제됩니다. 계속할까요?'))
      return
    run(async () => {
      await api('auth/users', item)
      setEmail('')
      setRole('viewer')
    })
  }
  const options = Object.entries(roles).map(([key, label]) => (
    <option key={key} value={key}>
      {label}
    </option>
  ))
  return (
    <div className="accounts">
      <div className="accountBody">
        <div className="accountRow">
          <a href="/">← Flooks 홈</a>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api('auth/logout', {})
                location.replace('/')
              })
            }
          >
            로그아웃
          </button>
        </div>
        <h1>내 계정</h1>
        <p>
          {user.email} · {roles[user.role]}
        </p>
        {error && <p role="alert">{error}</p>}
        {user.role === 'admin' && (
          <div className="accountCard">
            <h2>사용자 관리</h2>
            <p>주소를 등록하면 해당 사용자가 직접 인증코드를 요청할 수 있습니다.</p>
            <form
              className="accountRow"
              onSubmit={(e) => {
                e.preventDefault()
                save({ email: email.trim().toLowerCase(), role, active: true })
              }}
            >
              <input
                aria-label="사용자 이메일"
                type="email"
                placeholder="이메일"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <select
                aria-label="새 사용자 역할"
                value={role}
                onChange={(e) => setRole(e.target.value as User['role'])}
              >
                {options}
              </select>
              <button
                className="action"
                disabled={busy || users.some((u) => u.email === email.trim().toLowerCase())}
              >
                등록
              </button>
            </form>
            {users.map((u) => (
              <div key={u.email} className="accountRow entry">
                <span>
                  {u.email}
                  {u.email === user.email ? ' (나)' : ''}
                </span>
                <select
                  aria-label={u.email + ' 역할'}
                  disabled={busy || u.email === user.email}
                  value={u.role}
                  onChange={(e) => save({ ...u, role: e.target.value as User['role'] })}
                >
                  {options}
                </select>
                <button
                  disabled={busy || u.email === user.email}
                  onClick={() => save({ ...u, active: !u.active })}
                >
                  {u.active ? '비활성화' : '활성화'}
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="accountCard">
          <h2>개인 API 토큰</h2>
          <p>현재 계정 권한으로 30일간 사용할 수 있습니다. 발급 직후에만 토큰이 표시됩니다.</p>
          <form
            className="accountRow"
            onSubmit={(e) => {
              e.preventDefault()
              run(async () => {
                const data = await api<{ token: string }>('auth/tokens', { name })
                setSecret(data.token)
                setName('')
              })
            }}
          >
            <input
              aria-label="토큰 이름"
              required
              placeholder="토큰 이름"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="action" disabled={busy || !!secret}>
              발급
            </button>
          </form>
          {secret && (
            <div className="accountRow">
              <input
                aria-label="발급된 토큰"
                readOnly
                value={secret}
                onFocus={(e) => e.target.select()}
              />
              <button onClick={() => setSecret('')}>복사 완료</button>
            </div>
          )}
          {tokens.map((t) => (
            <div className="accountRow entry" key={t.id}>
              <span>{t.name}</span>
              {new Date(t.expires).toLocaleDateString('ko-KR')} 만료
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api('auth/revoke', { id: t.id })
                    setSecret('')
                  })
                }
              >
                폐기
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
