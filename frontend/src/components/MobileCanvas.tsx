import type { ReactNode, CSSProperties } from 'react'
import type { MobileLayout, MobileCell } from '../types'
import './mobileLayout.css'

export default function MobileCanvas({
  layout,
  render,
}: {
  layout: MobileLayout
  render: (cell: MobileCell) => ReactNode
}) {
  const gap = layout.gap
  return (
    <div className="mobileSections" style={{ gap }}>
      {layout.sections.map((s, n) => {
        if (!s.rows.length) return null
        const content = (
          <div className="mobileStack" style={{ gap }}>
            {s.rows.map((row) => (
              <div
                className="mobileLine"
                key={row[0].ref}
                style={{ columnGap: gap, rowGap: gap }}
              >
                {row.map((c) => (
                  <div
                    className="mobileCell"
                    data-ref={c.ref}
                    key={c.ref}
                    style={
                      {
                        minHeight: c.height,
                        '--cell-height': c.height ? c.height + 'px' : undefined,
                      } as CSSProperties
                    }
                  >
                    {c.title && <strong>{c.title}</strong>}
                    {render(c)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )
        return s.title || s.collapsed ? (
          <details key={n + ':' + !!s.collapsed} open={!s.collapsed}>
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
