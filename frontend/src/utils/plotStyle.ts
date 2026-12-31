import type { Definition } from '../types'
import { seriesPalette } from './chart.ts'

export type Palette = Record<string, Record<string, string>>

// A pinned dimension value follows its name even when a Top N query changes the series.
export function dimensionPalette(c: Definition, colors: Palette, names: string[]) {
  const field = c.type === 'line' ? c.series : c.x
  return seriesPalette(
    { ...c, seriesColors: { ...c.seriesColors, ...(field && colors[field]) } },
    names,
  )
}

export function targetBounds(target: Definition['targetLine']) {
  if (!target?.enabled) return {}
  return {
    min: ({ min }: { min: number }) => Math.min(0, min, target.value),
    max: ({ max }: { max: number }) => Math.max(0, max, target.value),
  }
}

export function legendLayout(position: string | undefined, width: number, mobile: boolean) {
  const compact = mobile || width < 480
  const side = !compact && (position === 'left' || position === 'right')
  const hidden = position === 'hidden'
  const bottom = position === 'bottom'
  const space = hidden || side ? 0 : 36
  const offsets = {
    top: bottom ? 0 : space,
    bottom: bottom ? space : 0,
    left: side && position === 'left' ? 128 : 0,
    right: side && position === 'right' ? 128 : 0,
  }
  return {
    offsets,
    legend: {
      show: !hidden,
      type: 'scroll',
      orient: side ? 'vertical' : 'horizontal',
      top: bottom ? undefined : 4,
      bottom: bottom || side ? 4 : undefined,
      left: side && position === 'right' ? undefined : 6,
      right: side && position === 'left' ? undefined : 6,
      width: side ? 112 : undefined,
      pageIconSize: 11,
      pageButtonItemGap: 5,
      pageButtonGap: 8,
    },
    textStyle: {
      fontSize: 11,
      width: compact ? Math.max(32, Math.min(64, width - 138)) : 78,
      overflow: 'truncate',
    },
  }
}
