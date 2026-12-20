import { useState, useEffect } from 'react'
import Dashboard from './components/Dashboard'
import { api } from './api'
import type { Config } from './types'
import Home from './home/Home'
import { AuthGate } from './Account'
import { visit } from './home/library'

export default function App() {
  const p = new URLSearchParams(location.search)
  return (
    <AuthGate>
      {(enabled) =>
        p.has('dashboard') || (p.size && !p.has('home')) ? (
          <Report />
        ) : (
          <Home account={enabled} />
        )
      }
    </AuthGate>
  )
}

function Report() {
  const [config, set] = useState<Config>(),
    [error, fail] = useState('')
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('dashboard') || 'sales_summary'
    api<Config>('dashboards/' + encodeURIComponent(id) + '?view=render')
      .then((c) => {
        document.title = c.dashboard.title + ' · Flooks'
        visit('dashboard/' + c.dashboard.id)
        set(c)
      })
      .catch((e) => fail(e.message))
  }, [])
  return config ? (
    <Dashboard config={config} />
  ) : (
    <p className="notice">
      {error || '보고서를 불러오는 중…'}{' '}
      {error && (
        <>
          <a href="/">홈</a> ·{' '}
          <a
            href={
              '?home=access&target=' +
              encodeURIComponent(
                'dashboard/' + new URLSearchParams(location.search).get('dashboard'),
              )
            }
          >
            접근 권한 요청
          </a>
        </>
      )}
    </p>
  )
}
