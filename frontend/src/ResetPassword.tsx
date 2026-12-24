import { useEffect, useState } from 'react'
import { api } from './api'

export default function ResetPassword({
  email,
  back,
}: {
  email: string
  back: (email: string) => void
}) {
  const [address, setAddress] = useState(email)
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email')
  const [delay, tick] = useState(0)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => {
    if (!delay) return
    const t = setTimeout(() => tick(delay - 1), 1000)
    return () => clearTimeout(t)
  }, [delay])
  async function submit(form?: FormData) {
    if (busy) return
    fail('')
    wait(true)
    try {
      if (form) {
        const password = String(form.get('password'))
        if (password !== form.get('confirm')) return fail('두 비밀번호가 일치하지 않습니다.')
        if ([...password].length < 12 || new TextEncoder().encode(password).length > 72)
          return fail('12자 이상, 최대 72바이트로 입력하세요.')
        await api('auth/reset', {
          email: address,
          code: form.get('code'),
          newPassword: password,
        })
        setStep('done')
      } else {
        await api('auth/reset-code', { email: address })
        tick(60)
        setStep('code')
      }
    } catch {
      fail(
        form
          ? '인증코드가 틀렸거나 만료되었습니다. 코드를 확인하거나 다시 요청하세요.'
          : '요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.',
      )
    } finally {
      wait(false)
    }
  }
  return (
    <form
      className="accountCard"
      onSubmit={(e) => {
        e.preventDefault()
        if (step !== 'done') submit(step === 'code' ? new FormData(e.currentTarget) : undefined)
      }}
    >
      <strong>
        <i>F</i> flooks
      </strong>
      <h1>비밀번호 재설정</h1>
      {step === 'done' ? (
        <p role="status">
          비밀번호를 변경하고 모든 세션과 개인 API 토큰을 종료했습니다. 새 비밀번호로
          로그인하세요.
        </p>
      ) : (
        <>
          <p>
            {step === 'email'
              ? '가입한 이메일 주소를 입력하세요.'
              : '활성 계정이면 재설정 메일이 발송됩니다. 8자리 코드를 5분 안에 입력하세요.'}
          </p>
          <label>
            이메일
            <input
              required
              type="email"
              autoComplete="username"
              value={address}
              readOnly={step === 'code' || busy}
              onChange={(e) => setAddress(e.target.value)}
            />
          </label>
          {step === 'code' && (
            <>
              <label>
                재설정 코드
                <input
                  required
                  autoFocus
                  name="code"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{8}"
                  maxLength={8}
                />
              </label>
              <label>
                새 비밀번호 (12자 이상, 최대 72바이트)
                <input
                  required
                  minLength={12}
                  type="password"
                  name="password"
                  autoComplete="new-password"
                />
              </label>
              <label>
                새 비밀번호 확인
                <input
                  required
                  minLength={12}
                  type="password"
                  name="confirm"
                  autoComplete="new-password"
                />
              </label>
              <p>
                변경하면 모든 기기에서 로그아웃되고 개인 API 토큰이 폐기됩니다. 2단계 인증
                설정은 유지됩니다.
              </p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="action" disabled={busy}>
            {busy ? '처리 중…' : step === 'email' ? '재설정 코드 받기' : '비밀번호 변경'}
          </button>
          {step === 'code' && (
            <button type="button" disabled={busy || delay > 0} onClick={() => submit()}>
              {delay ? delay + '초 후 재전송' : '코드 재전송'}
            </button>
          )}
        </>
      )}
      <button type="button" disabled={busy} onClick={() => back(address)}>
        로그인으로 돌아가기
      </button>
    </form>
  )
}
