import type { Definition, ColumnStyle, Presets, Picker, Selection } from '../types'

export function resolvedChart(c: Definition, presets?: Presets) {
  const common = c.preset && presets?.[c.preset]
  if (!common) return c
  // 조회 응답에서 생략된 크기는 0, 여백은 null로 전달된다.
  const overrides = Object.entries(c.style || {}).filter(
    ([key, v]) => v != null && v !== '' && (v !== 0 || key === 'padding'),
  )
  return { ...c, style: { ...common, ...Object.fromEntries(overrides) } as Definition['style'] }
}

type Rule = NonNullable<ColumnStyle['rules']>[number]
export function matchRule(column: ColumnStyle | undefined, value: unknown, total = false) {
  return column?.rules?.find((r) => {
    if (total && !r.totals) return false
    const blank = value == null || value === ''
    if (r.operator === 'empty') return blank
    if (blank) return false
    const text = String(value)
    switch (r.operator) {
      case 'eq':
        return text === r.value
      case 'contains':
        return text.includes(r.value)
      case 'starts':
        return text.startsWith(r.value)
      case 'ends':
        return text.endsWith(r.value)
    }
    const n = Number(value),
      limit = Number(r.value)
    if (!text.trim() || !r.value.trim() || !Number.isFinite(n) || !Number.isFinite(limit))
      return false
    switch (r.operator) {
      case 'between':
        return !!r.upper?.trim() && n >= limit && n <= Number(r.upper)
      case 'lt':
        return n < limit
      case 'lte':
        return n <= limit
      case 'gt':
        return n > limit
      case 'gte':
        return n >= limit
    }
  })
}
export function rowRule(
  c: Definition,
  fields: string[],
  row: Record<string, unknown>,
  total = false,
) {
  for (const k of fields) {
    const rule = matchRule(c.columnStyles?.[k], row[k], total)
    if (rule?.row) return rule
  }
}
export function cellStyle(
  column?: ColumnStyle,
  value?: unknown,
  total = false,
  highlight?: Rule,
) {
  const body = arguments.length > 1
  const rule = body ? (matchRule(column, value, total) ?? highlight) : undefined
  const background = rule?.color ?? (body ? column?.background : undefined)
  const color = rule?.textColor ?? (body ? column?.textColor : undefined)
  return {
    textAlign: column?.align || undefined,
    ...(column?.wrap ? { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' as const } : {}),
    background,
    ...(color && { color }),
    ...(background && { '--rule-color': background }),
    ...(color && { '--field-ink': color }),
  }
}

export function heatWeight(value: unknown, maximum: number, style?: ColumnStyle) {
  if (value == null) return 0
  const n = Number(value)
  if (style?.heatMin == null && style?.heatMax == null)
    return Math.min(1, Math.abs(n) / (maximum || 1))
  const low = style.heatMin ?? 0,
    high = style.heatMax ?? maximum
  if (high <= low) return n > low ? 1 : 0
  return Math.max(0, Math.min(1, (n - low) / (high - low)))
}

const palette = [
  '#2679ff',
  '#ff9844',
  '#af74ef',
  '#93bd42',
  '#f868a3',
  '#5859bb',
  '#e4b46c',
  '#319996',
  '#ef5350',
  '#4caf50',
  '#ffa726',
  '#26c6da',
]

// 자동 색상이 충돌할 때만 대체한다. 사용자가 지정한 색상은 항상 우선한다.
export function seriesPalette(c: Definition, keys: string[]) {
  const colors = new Map<string, string>()
  const used = new Set(keys.map((k) => seriesColor(c, k).toLowerCase()))
  const spare = palette.filter((v) => !used.has(v))
  const assigned = new Set(Object.values(c.seriesColors || {}).map((v) => v.toLowerCase()))
  for (const k of [...keys].sort()) {
    let color = seriesColor(c, k)
    if (!c.seriesColors?.[k] && assigned.has(color.toLowerCase()))
      color = spare.shift() ?? color
    colors.set(k, color)
    assigned.add(color.toLowerCase())
  }
  return keys.map((k) => colors.get(k)!)
}

export function seriesColor(c: Definition, key: string) {
  const color = c.seriesColors?.[key]
  if (typeof color === 'string') return color
  let hash = 0
  for (const ch of key) hash = (Math.imul(hash, 31) + ch.codePointAt(0)!) >>> 0
  return palette[hash % palette.length]
}

export function styleFields(c: Definition) {
  if (c.type === 'scorecard') return [c.metric]
  if (c.type === 'line') return [c.x, c.y]
  return [...(c.type === 'bar' ? [c.x] : c.rows), ...(c.columns || []), ...c.metrics]
}

export function copyStyle(source: Definition, target: Definition): Definition {
  const keys = styleFields(target)
  const compatible = <T>(values?: Record<string, T>) =>
    values && Object.fromEntries(Object.entries(values).filter(([k]) => keys.includes(k)))
  const {
    preset,
    style,
    decimals,
    format,
    xFormat,
    yFormat,
    tooltipFormat,
    legend,
    rowHeight,
    seriesColors,
  } = source
  return {
    ...target,
    preset,
    style,
    decimals,
    format,
    xFormat,
    yFormat,
    tooltipFormat,
    legend,
    rowHeight,
    seriesColors,
    columnStyles: compatible(source.columnStyles),
    heatmap: compatible(source.heatmap),
  } as Definition
}

export function pickerSelection(p: Picker, range: Selection['dateRange'], batch?: number) {
  const options = p.options || []
  return {
    dateRange: p.single ? { start: range.start, end: range.start } : range,
    batch: options.find((o) => o.value === batch)?.value ?? options[0]?.value,
  }
}

// 차원과 지표를 잃지 않는 전환만 제공한다.
export function conversions(c: Definition, dimensions: string[]) {
  const out: Record<string, Partial<Definition>> = {}
  if (c.type === 'table' && c.rows.length && c.metrics.length) {
    if (c.rows.length === 1)
      out.bar = {
        x: c.rows[0],
        rows: undefined,
        sort: c.sort?.field === c.rows[0] ? undefined : c.sort,
      }
    const extra = dimensions.find((k) => !c.rows.includes(k))
    if (c.rows.length > 1 || extra)
      out.pivot = {
        rows: c.rows.length > 1 ? c.rows.slice(0, -1) : c.rows,
        columns: [c.rows.length > 1 ? c.rows.at(-1)! : extra!],
        sort: c.rows.includes(c.sort?.field) ? undefined : c.sort,
      }
    if (c.rows.length <= 2 && c.metrics.length === 1)
      out.line = {
        x: c.rows[0],
        series: c.rows[1],
        sort: undefined,
        y: c.metrics[0],
        rows: undefined,
        metrics: undefined,
      }
  }
  if (c.type === 'bar') out.table = { rows: [c.x], x: undefined, denominator: undefined }
  if (c.type === 'line')
    out.table = {
      rows: c.series ? [c.x, c.series] : [c.x],
      metrics: [c.y],
      x: undefined,
      series: undefined,
      y: undefined,
      sort: undefined,
    }
  if (c.type === 'pivot') out.table = { rows: [...c.rows, ...c.columns], columns: undefined }
  for (const [type, patch] of Object.entries(out)) {
    if (type === 'table')
      Object.assign(patch, {
        topN: undefined,
        other: undefined,
        legend: undefined,
        seriesColors: undefined,
        xFormat: undefined,
        yFormat: undefined,
        tooltipFormat: undefined,
        inset: undefined,
      })
    if (type === 'line' || type === 'bar')
      Object.assign(patch, {
        columns: undefined,
        pageSize: undefined,
        showTotals: undefined,
        heatmap: undefined,
        rowHeight: undefined,
        denominator: undefined,
      })
    if (type === 'pivot') patch.pageSize = undefined
  }
  return out
}
