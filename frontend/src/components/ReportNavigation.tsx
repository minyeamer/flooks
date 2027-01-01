import { localConditions, type ReportBinding, type ReportItem } from '../home/library'
import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { Icon, Menu } from '../home/Navigation'
import { linkedHref, linkedParams } from '../utils/reportBindings'
import type { Selection } from '../types'
import './reportNavigation.css'

export type ReportIndex = {
  id: string
  bindings?: ReportBinding[]
  title: string
  dashboards: ({ id: string; title: string } & ReportItem)[]
}

function Contents({
  report,
  active,
  sel,
  personal,
}: {
  report: ReportIndex
  active: string
  sel: Selection
  personal: boolean
}) {
  const conditions = (report.bindings || []).filter((b) => Object.hasOwn(b.targets, active))
  const params = (to: string) => linkedParams(conditions, active, to, sel)
  const [notice, notify] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        new URL(linkedHref(report.id, active, params(active)), location.href).href,
      )
      notify('링크를 복사했습니다.')
    } catch {
      notify('클립보드 권한을 확인하세요.')
    }
  }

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
              href={linkedHref(report.id, id, personal ? new URLSearchParams() : params(id))}
              aria-current={active === id ? 'page' : undefined}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                if (active === id) return e.preventDefault()
                if (personal && params(id).size) {
                  e.preventDefault()
                  const token = crypto.randomUUID()
                  if (!localConditions(report.id, id, token, params(id)).size) {
                    notify('개인 조건을 전달하려면 브라우저 저장 공간을 확인하세요.')
                    return
                  }
                  location.assign(
                    linkedHref(report.id, id, new URLSearchParams({ 'report.local': token })),
                  )
                }
              }}
            >
              <Icon name={icon || 'dashboard'} />
              {title || id}
            </a>
          </Fragment>
        ))}
      </nav>
      {!!conditions.length && (
        <section className="reportConditions">
          <strong>공통 조건</strong>
          {conditions.map(({ label, targets }) => {
            const key = targets[active]
            const { start, end } = sel.dateRange
            const value =
              key === 'period'
                ? start === end
                  ? start
                  : start + ' ~ ' + end
                : sel.filters[key.slice(7)]?.join(', ') || '전체'
            return (
              <div key={label}>
                <small>{label}</small>
                <div title={value}>{value}</div>
              </div>
            )
          })}
          {personal ? (
            <small>개인 보기 · 이 탭에서만 유지</small>
          ) : (
            <button onClick={copy}>공통 조건 포함 링크 복사</button>
          )}
          <small role="status">{notice}</small>
        </section>
      )}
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
  sel: Selection,
  personal: boolean,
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
  const contents = <Contents report={report} active={active} sel={sel} personal={personal} />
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
