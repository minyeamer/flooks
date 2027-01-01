import type { ReportItem } from '../home/library'
import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { Icon, Menu } from '../home/Navigation'
import { dashboardLink } from '../utils/analysis'
import './reportNavigation.css'

export type ReportIndex = {
  id: string
  title: string
  dashboards: ({ id: string; title: string } & ReportItem)[]
}

function Contents({ report, active }: { report: ReportIndex; active: string }) {
  const current = useRef<HTMLAnchorElement>(null)
  useLayoutEffect(() => {
    const link = current.current
    const panel = link?.closest<HTMLElement>('aside, dialog')
    if (!link || !panel) return
    const observer = new ResizeObserver(() => {
      if (!panel.clientHeight) return
      const top = link.offsetTop
      if (
        top < panel.scrollTop ||
        top + link.offsetHeight > panel.scrollTop + panel.clientHeight
      )
        panel.scrollTop = top - panel.clientHeight / 2
    })
    observer.observe(panel)
    return () => observer.disconnect()
  }, [active])
  return (
    <div className="reportContents">
      <strong>{report.title}</strong>
      <div className="reportCount">
        대시보드 <span>{report.dashboards.length}</span>
      </div>
      <nav aria-label="리포트 대시보드">
        {report.dashboards.map(({ id, title, section, icon }, i) => (
          <Fragment key={id}>
            {section && section !== report.dashboards[i - 1]?.section && (
              <strong className="reportSection">{section}</strong>
            )}
            <a
              ref={active === id ? current : undefined}
              href={dashboardLink(id, undefined, report.id)}
              aria-current={active === id ? 'page' : undefined}
              onClick={(e) => {
                if (active === id && !e.metaKey && !e.ctrlKey && !e.shiftKey) e.preventDefault()
              }}
            >
              <Icon name={icon || 'dashboard'} />
              {title || id}
            </a>
          </Fragment>
        ))}
      </nav>
      <a className="reportHome" href="/">
        ← Flooks 홈
      </a>
    </div>
  )
}

export function useReportNavigation(
  report: ReportIndex | undefined,
  active: string,
  viewport: number,
) {
  const storageKey = 'flooks.report.collapsed'
  const [collapsed, collapse] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) === '1'
    } catch {
      return false
    }
  })
  if (!report) return { width: viewport }
  const contents = <Contents report={report} active={active} />
  if (viewport <= 1024)
    return { width: viewport, trigger: <Menu title="리포트 탐색">{contents}</Menu> }

  const size = collapsed ? 0 : 240
  const label = collapsed ? '리포트 목록 펼치기' : '리포트 목록 접기'
  return {
    width: viewport - size,
    sidebar: (
      <aside
        id="reportSidebar"
        aria-label="리포트 탐색"
        hidden={collapsed}
        style={{ width: size }}
      >
        {!collapsed && contents}
      </aside>
    ),
    trigger: (
      <button
        className="reportToggle"
        title={label}
        aria-label={label}
        aria-expanded={!collapsed}
        aria-controls="reportSidebar"
        onClick={() => {
          collapse(!collapsed)
          try {
            sessionStorage.setItem(storageKey, collapsed ? '0' : '1')
          } catch {}
        }}
      >
        <svg
          width="21"
          height="21"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="1.7"
          fill="none"
          aria-hidden
        >
          <rect x="2" y="4" width="20" height="16" rx="3" />
          <path d="M9 4v16" />
          <path d={collapsed ? 'M14 9l3 3-3 3' : 'M17 9l-3 3 3 3'} />
        </svg>
      </button>
    ),
  }
}
