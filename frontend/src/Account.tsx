import ResetPassword from './ResetPassword'
import { useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import { setAccountStorage } from './home/library'
import './account.css'

import { AccountContext, Appearance, Profile, roles, type Session } from './Profile'
import Access from './Access'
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
  if (session.enabled && !session.user) return <Login />
  const page = new URLSearchParams(location.search).get('home')
  return (
    <AccountContext.Provider value={session}>
      {session.user && page === 'account' ? (
        <Account session={session} />
      ) : session.user && page === 'access' ? (
        <Access />
      ) : (
        children(session.enabled)
      )}
    </AccountContext.Provider>
  )
}

function Login() {
  const [reset, resetMode] = useState(false)
  const [signup, mode] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [step, set] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [mfa, toggle] = useState(false)
  const [delay, tick] = useState(0)
  useEffect(() => {
    if (delay) {
      const timer = setTimeout(() => tick(delay - 1), 1000)
      return () => clearTimeout(timer)
    }
  }, [delay])
  async function submit(code = '', resend = false) {
    fail('')
    wait(true)
    try {
      const path = signup ? (code ? 'verify' : 'code') : 'login'
      const data = await api<{ step?: string }>('auth/' + path, {
        email,
        password: path === 'code' ? undefined : password,
        code,
        mfa,
      })
      if (data.step === 'pending') {
        set('pending')
        setPassword('')
        return
      }
      if (data.step === 'challenge' || path === 'code' || resend) {
        set('code')
        tick(60)
        return
      }
      location.reload()
    } catch {
      fail('이메일, 비밀번호, 인증코드 및 가입 승인 상태를 확인하세요.')
    } finally {
      wait(false)
    }
  }
  const content = reset ? (
    <ResetPassword
      email={email}
      back={(value) => {
        setEmail(value)
        resetMode(false)
      }}
    />
  ) : (
    <form
      className="accountCard"
      onSubmit={(e) => {
        e.preventDefault()
        submit(String(new FormData(e.currentTarget).get('code') || ''))
      }}
    >
      <strong>
        <i>F</i> flooks
      </strong>
      <h1>
        {step === 'pending'
          ? '가입 승인 대기'
          : step
            ? '이메일 인증'
            : signup
              ? '회원가입 · 첫 로그인'
              : '로그인'}
      </h1>
      {step === 'pending' ? (
        <p>이메일 인증을 마쳤습니다. 기본 그룹 가입이 승인되면 로그인하세요.</p>
      ) : (
        <>
          <p>
            {step
              ? '메일로 받은 8자리 코드를 5분 안에 입력하세요.'
              : signup
                ? '처음 사용하거나 기존 계정의 비밀번호를 등록하려면 이메일을 인증하세요.'
                : '이메일과 비밀번호를 입력하세요.'}
          </p>
          <label>
            이메일
            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              readOnly={!!step}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {(!signup || step) && (
            <label>
              {signup ? '새 비밀번호 (12자 이상, 최대 72바이트)' : '비밀번호'}
              <input
                required
                type="password"
                minLength={12}
                autoComplete={signup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}
          {step && (
            <label>
              인증코드
              <input
                name="code"
                autoFocus
                required
                pattern="[0-9]{8}"
                maxLength={8}
                inputMode="numeric"
                autoComplete="one-time-code"
              />
            </label>
          )}
          {step && signup && (
            <label className="switchRow">
              <input type="checkbox" checked={mfa} onChange={(e) => toggle(e.target.checked)} />
              로그인 시 이메일 2단계 인증
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="action" disabled={busy}>
            {busy ? '처리 중…' : signup ? (step ? '인증 및 등록' : '인증코드 받기') : '로그인'}
          </button>
          {step && (
            <button type="button" disabled={busy || delay > 0} onClick={() => submit('', true)}>
              {delay ? delay + '초 후 재전송' : '코드 재전송'}
            </button>
          )}
        </>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          mode(step === 'code' ? signup : !signup)
          set('')
          setPassword('')
          fail('')
        }}
      >
        {step === 'code'
          ? '다시 입력'
          : signup
            ? '로그인으로 돌아가기'
            : '회원가입 · 첫 로그인'}
      </button>
      {!signup && !step && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setPassword('')
            fail('')
            resetMode(true)
          }}
        >
          비밀번호 찾기
        </button>
      )}
    </form>
  )
  return (
    <div className="accounts login">
      <div className="loginTheme">
        <Appearance />
      </div>
      {content}
    </div>
  )
}
function Account({ session }: { session: Session }) {
  const user = session.user!
  const [tokens, setTokens] = useState<Token[]>([])
  const [secret, setSecret] = useState('')
  const [error, fail] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(action?: () => Promise<void>) {
    fail('')
    setBusy(true)
    try {
      await action?.()
      setTokens(await api<Token[]>('auth/tokens'))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    run()
  }, [])
  return (
    <div className="accounts">
      <div className="accountBody">
        <div className="accountRow">
          <a href="/">← Flooks 홈</a>
          <Profile />{' '}
        </div>
        <h1>내 계정</h1>
        <p>
          {user.email} · {roles[session.level || 0]}
        </p>
        {error && <p role="alert">{error}</p>}
        <a href="?home=access">관리자 페이지 · 그룹 및 권한 →</a>
        <form
          className="accountCard"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            run(async () => {
              await api('auth/security', {
                password: data.get('password'),
                newPassword: data.get('next'),
                mfa: data.has('mfa'),
              })
              location.replace('/')
            })
          }}
        >
          <h2>비밀번호와 2단계 인증</h2>
          <label>
            현재 비밀번호
            <input required name="password" type="password" autoComplete="current-password" />
          </label>
          <label>
            새 비밀번호 (변경할 때만 12자 이상)
            <input name="next" type="password" minLength={12} autoComplete="new-password" />
          </label>
          <label className="switchRow">
            <input name="mfa" type="checkbox" defaultChecked={session.mfa} />
            이메일 2단계 인증
          </label>
          <p>
            {session.forced
              ? '그룹 정책에 따라 개인 설정과 관계없이 2단계 인증이 필수입니다. '
              : ''}
            저장하면 모든 세션과 개인 API 토큰이 종료됩니다.
          </p>
          <button className="action" disabled={busy}>
            저장 후 다시 로그인
          </button>
        </form>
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
