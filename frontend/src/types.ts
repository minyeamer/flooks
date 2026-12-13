export type Box = { group?: string; locked?: boolean; z?: number; x: number; y: number; width: number; height: number }
export type Field = { label: string; format: string }
export type Dataset = {
  name: string
  dateField: string
  dimensions: Record<string, Field>
  metrics: Record<string, Field>
}
export type Definition = {
  id: string
  title: string
  type: string
  dataset: string
  metric: string
  comparison: string
  comparisonMode: string
  format: string
  decimals: number | null
  style: {
    padding: number | null
    color: string
    background: string
    titleSize: number
    valueSize: number
    comparisonSize: number
  }
  x: string
  y: string
  series: string
  metrics: string[]
  filters: { field: string; operator: string; value: string[] }[]
  timeRange: { mode: string; days: number }
  topN: number
  other: boolean
  xFormat: string
  yFormat: string
  tooltipFormat: string
  legend: { position: string }
  inset: number
  denominator: string
  sort: { field: string; direction: string }
  rows: string[]
  columns: string[]
  showTotals: boolean
  heatmap: Record<string, string>
  pageSize: number
}
export type FilterDef = Box & {
  id: string
  field: string
  dataset: string
  type: string
  operator: string
  default: string[]
  scope: string[]
}
export type Config = {
  editor: boolean
  warning: string
  datasets: Record<string, Dataset>
  charts: Record<string, Definition>
  dashboard: {
    id: string
    title: string
    timezone: string
    canvas: { width: number; height: number; background: string }
    filters: FilterDef[]
    panels: (Box & { chart: string })[]
    texts: (Box & { text: string; color: string; size: number })[]
    datePicker: Box
  }
}
export type Selection = { dateRange: { start: string; end: string }; filters: Record<string, string[]> }
export type Row = Record<string, string | number | null>
export type Result = {
  end?: string
  rows?: Row[]
  value?: number | null
  previous?: number | null
  error?: string
}
export type Props = { c: Definition; d: Dataset; end?: string; rows: Row[] }
