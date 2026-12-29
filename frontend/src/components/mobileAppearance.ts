import { createContext } from 'react'
import type { Definition, MobileCell } from '../types'

export const CellContext = createContext<MobileCell | undefined>(undefined)

export function mobileAppearance(chart: Definition, cell?: MobileCell): Definition {
  if (!cell?.chartTitle && !cell?.style && !cell?.format) return chart
  return {
    ...chart,
    ...cell.format,
    title: cell.chartTitle || chart.title,
    style: { ...chart.style, ...cell.style },
  }
}

export function firstWidth(row: MobileCell[]) {
  if (row.length === 1) return row[0].widthPercent ?? 100
  return Math.max(25, Math.min(75, row[0].widthPercent ?? 100 - (row[1].widthPercent ?? 50)))
}

export function mobileAttributes(cell?: MobileCell) {
  return {
    'data-ink': !!cell?.style?.color,
    'data-fill': !!cell?.style?.background,
    'data-font': !!cell?.style?.valueSize,
    'data-delta': !!cell?.style?.comparisonSize,
  }
}
export function mobileVars(cell?: MobileCell): React.CSSProperties {
  const style = cell?.style
  return {
    '--mobile-color': style?.color,
    '--mobile-bg': style?.background,
    '--bodySize': style?.valueSize ? style.valueSize + 'px' : undefined,
    '--mobile-delta': style?.comparisonSize ? style.comparisonSize + 'px' : undefined,
    '--headingSize': style?.titleSize ? style.titleSize + 'px' : undefined,
    '--mobile-padding': style?.padding != null ? style.padding + 'px' : undefined,
  } as React.CSSProperties
}
