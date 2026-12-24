import { createContext, useContext, type ReactNode } from 'react'
import type { Definition, Row } from '../types'
import { cellPick, matches, type Cross } from '../utils/cross'
import { Dimension } from './Explore'
import './cross.css'

export const CrossContext = createContext<{
  active: Cross[]
  drill: boolean
  choose: (pick: Cross, add: boolean) => void
} | null>(null)

export function Cell({
  chart,
  fields,
  row,
  children,
  dimension,
}: {
  chart: Definition
  fields: string[]
  row: Row
  children: ReactNode
  dimension?: string
}) {
  const control = useContext(CrossContext)
  if (!control || control.drill) {
    if (dimension)
      return (
        <Dimension chart={chart} field={dimension} value={row[dimension]}>
          {children}
        </Dimension>
      )
    return <>{children}</>
  }
  const pick = cellPick(chart, fields, row)
  if (!pick) return <span title="빈 차원값이 있어 선택할 수 없습니다">{children}</span>
  const current = control.active.find((x) => x.source === chart.id)
  return (
    <button
      type="button"
      className="crossCell"
      aria-pressed={matches(current, pick)}
      title={
        String(children) + ' · 교차 필터' + (fields.length === 1 ? ' · Ctrl/⌘로 다중 선택' : '')
      }
      onClick={(e) => {
        if (!window.getSelection()?.isCollapsed) return
        control.choose(pick, e.ctrlKey || e.metaKey)
      }}
    >
      {children}
    </button>
  )
}
