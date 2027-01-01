import { useState, useEffect } from 'react'
import type { ReportIndex } from './components/ReportNavigation'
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
        p.has('report') || p.has('dashboard') || (p.size && !p.has('home')) ? (
          <Viewer />
        ) : (
          <Home account={enabled} />
        )
      }
    </AuthGate>
  )
}

function Viewer() {
  const [config, set] = useState<Config>()
  const [report, setReport] = useState<ReportIndex>()
  const [error, fail] = useState('')
  const params = new URLSearchParams(location.search)
  const reportId = params.get('report')
  const selected = params.get('dashboard')
  useEffect(() => {
    const controller = new AbortController()
    const get = <T,>(path: string) => api<T>(path, undefined, controller.signal)
    async function load() {
      let id = selected || 'sales_summary'
      let title = ''
      if (reportId !== null) {
        if (!/^[a-zA-Z_]\w*$/.test(reportId)) throw Error('잘못된 리포트 링크입니다.')
        const index = await get<ReportIndex>('reports/' + reportId + '?view=navigation').catch(() => {
          throw Error('리포트를 열 수 없습니다. 링크와 접근 권한을 확인하세요.')
        })
        setReport(index)
        if (!index.dashboards.length) throw Error('이 리포트에 조회할 수 있는 대시보드가 없습니다.')
        id = selected ?? index.dashboards[0].id
        if (!index.dashboards.some((item) => item.id === id))
          throw Error('이 리포트에서 해당 대시보드를 열 수 없습니다.')
        title = index.title + ' · '
      }
      const c = await get<Config>('dashboards/' + encodeURIComponent(id) + '?view=render')
      document.title = c.dashboard.title + ' · ' + title + 'Flooks'
      visit('dashboard/' + c.dashboard.id)
      if (reportId) visit('report/' + reportId)
      set(c)
    }
    load().catch((e) => {
      if (!controller.signal.aborted) fail(e.message)
    })
    return () => controller.abort()
  }, [reportId, selected])
  const target = reportId !== null ? 'report/' + reportId : 'dashboard/' + selected
  return config ? (
    <Dashboard config={config} report={report} />
  ) : (
    <p className="notice" role="status">
      {error || '불러오는 중…'}{' '}
      {error && (
        <>
          <a href="/">홈</a> ·{' '}
          {report ? (
            report.dashboards.length ? <a href={'?report=' + report.id}>리포트 처음으로</a> : '리포트 관리자에게 문의하세요.'
          ) : (
            <a href={'?home=access&target=' + encodeURIComponent(target)}>접근 권한 요청</a>
          )}
        </>
      )}
    </p>
  )
}
