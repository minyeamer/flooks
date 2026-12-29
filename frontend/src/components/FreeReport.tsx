import type { ReactNode } from 'react'
import type { MobileLayout } from '../types'
import { CellContext, mobileAttributes, mobileVars } from './mobileAppearance'
import { place } from '../utils/place'

export function FreeReport({
  layout,
  nodes,
  width,
}: {
  layout: MobileLayout
  nodes: Map<string, ReactNode>
  width: number
}) {
  const canvas = layout.canvas!
  const scale = Math.min(1, width / canvas.width)
  return (
    <div
      style={{ width: canvas.width * scale, height: canvas.height * scale, margin: '0 auto' }}
    >
      <div
        className="freeSheet"
        style={{
          width: canvas.width,
          height: canvas.height,
          transform: 'scale(' + scale + ')',
        }}
      >
        {layout.sections
          .flatMap((s) => s.rows.flat())
          .map((cell) => {
            const b = cell.frame!
            return (
              <div
                key={cell.ref}
                className="mobileCell"
                data-ref={cell.ref}
                {...mobileAttributes(cell)}
                style={{ ...place(b), position: 'absolute', ...mobileVars(cell) }}
              >
                <CellContext.Provider value={cell}>
                  {cell.text ? (
                    <strong style={{ fontSize: cell.text.size, color: cell.text.color }}>
                      {cell.text.text}
                    </strong>
                  ) : (
                    nodes.get(cell.ref)
                  )}
                </CellContext.Provider>
              </div>
            )
          })}
      </div>
    </div>
  )
}
