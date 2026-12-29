import { CellContext, firstWidth, mobileAttributes, mobileVars } from './mobileAppearance'
import type { ReactNode, CSSProperties } from 'react'
import type { MobileLayout, MobileCell } from '../types'
import './mobileLayout.css'

export default function MobileCanvas({
  folds,
  onFold,
  afterRow,
  layout,
  render,
}: {
  folds?: Record<number, boolean>
  onFold?: (n: number, collapsed: boolean) => void
  afterRow?: (refs: string[]) => ReactNode
  layout: MobileLayout
  render: (cell: MobileCell) => ReactNode
}) {
  const gap = layout.gap
  return (
    <div className="mobileSections" style={{ gap }}>
      {layout.sections.map((s, n) => {
        if (!s.rows.length) return null
        const collapsed = folds?.[n] ?? !!s.collapsed
        const content =
          onFold && collapsed ? null : (
            <div className="mobileStack" style={{ gap }}>
              {s.rows.map((row) => (
                <div
                  className="mobileLine"
                  key={row[0].ref}
                  style={
                    {
                      gap,
                      '--left': firstWidth(row) + 'fr',
                      '--right': 100 - firstWidth(row) + 'fr',
                    } as CSSProperties
                  }
                >
                  {row.map((c) => (
                    <div
                      className="mobileCell"
                      data-ref={c.ref}
                      {...mobileAttributes(c)}
                      key={c.ref}
                      style={
                        {
                          minHeight: c.height,
                          width:
                            row.length === 1 && c.widthPercent
                              ? c.widthPercent + '%'
                              : undefined,
                          ...mobileVars(c),
                          '--cell-height': c.height ? c.height + 'px' : undefined,
                        } as CSSProperties
                      }
                    >
                      {c.title && <strong>{c.title}</strong>}
                      <CellContext.Provider value={c}>{render(c)}</CellContext.Provider>
                    </div>
                  ))}
                  {afterRow?.(row.map((c) => c.ref))}
                </div>
              ))}
            </div>
          )
        return s.title || s.collapsed ? (
          <details
            key={n + ':' + !!s.collapsed}
            open={!collapsed}
            onToggle={(e) => {
              if (e.currentTarget.open === collapsed) onFold?.(n, !e.currentTarget.open)
            }}
          >
            <summary>{s.title || '섹션 ' + (n + 1)}</summary>
            {content}
          </details>
        ) : (
          <div key={n}>{content}</div>
        )
      })}
      {!layout.sections.some((s) => s.rows.length) && <p>모바일에 배치된 요소가 없습니다.</p>}
    </div>
  )
}
