import { useState, useEffect } from 'react'
import Dashboard from './components/Dashboard'
import { api } from './api'
import type { Config } from './types'
export default function App() {
  const [config, set] = useState<Config>(),
    [error, fail] = useState('')
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('dashboard') || 'sales_summary'
    api<Config>('dashboards/' + encodeURIComponent(id) + '?view=render')
      .then((c) => {
        document.title = c.dashboard.title + ' · Flooks'
        set(c)
      })
      .catch((e) => fail(e.message))
  }, [])
  return config ? (
    <Dashboard config={config} />
  ) : (
    <p className="notice">{error || '보고서를 불러오는 중…'}</p>
  )
}
