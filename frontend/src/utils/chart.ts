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

export function cellStyle(column?: ColumnStyle, value?: unknown) {
  const rule =
    value == null
      ? undefined
      : column?.rules?.find((r) => {
          if (r.operator === 'eq') return String(value) === r.value
          if (r.operator === 'contains') return String(value).includes(r.value)
          const n = Number(value),
            threshold = Number(r.value)
          if (
            !String(value).trim() ||
            !r.value.trim() ||
            !Number.isFinite(n) ||
            !Number.isFinite(threshold)
          )
            return false
          return {
            lt: n < threshold,
            lte: n <= threshold,
            gt: n > threshold,
            gte: n >= threshold,
          }[r.operator]
        })
  return {
    textAlign: column?.align || undefined,
    ...(column?.wrap ? { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' as const } : {}),
    background: rule?.color,
    ...(rule && { '--rule-color': rule.color }),
  }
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
    if (c.rows.length === 2 && c.metrics.length === 1)
      out.line = {
        x: c.rows[0],
        series: c.rows[1],
        y: c.metrics[0],
        rows: undefined,
        metrics: undefined,
      }
  }
  if (c.type === 'bar') out.table = { rows: [c.x], x: undefined, denominator: undefined }
  if (c.type === 'line')
    out.table = {
      rows: [c.x, c.series],
      metrics: [c.y],
      x: undefined,
      series: undefined,
      y: undefined,
      sort: undefined,
    }
  if (c.type === 'pivot') out.table = { rows: [...c.rows, ...c.columns], columns: undefined }
  return out
}
