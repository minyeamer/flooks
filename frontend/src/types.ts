export type Box = {
  mobileOnly?: boolean
  group?: string
  locked?: boolean
  z?: number
  x: number
  y: number
  width: number
  height: number
}
export type Field = import('./home/datasetModel').FieldNotes & { label: string; format: string; type?: string }
export type Dataset = Pick<import('./home/catalog').Catalog, 'freshness' | 'origin' | 'description' | 'dbtModel' | 'dbtDescription' | 'dbtParents' | 'dbtGeneratedAt'> & {
  name: string
  dateField: string
  dimensions: Record<string, Field>
  metrics: Record<string, Field>
}
export type Picker = Box & {
  rangeId?: string
  single?: boolean
  parameter?: string
  options?: { label: string; value: number }[]
}
export type Presets = Record<string, Partial<Definition['style']>>
export type ColumnStyle = {
  heatMin?: number
  heatMax?: number
  format?: string
  decimals?: number
  ungrouped?: boolean
  parentheses?: boolean
  zero?: string
  empty?: string
  background?: string
  textColor?: string
  width?: number
  wrap?: boolean
  hideTotal?: boolean
  align?: 'left' | 'center' | 'right' | ''
  rules?: {
    operator:
      'lt' | 'lte' | 'gt' | 'gte' | 'eq' | 'contains' | 'between' | 'empty' | 'starts' | 'ends'
    upper?: string
    textColor?: string
    totals?: boolean
    row?: boolean
    value: string
    color: string
  }[]
}
export type PivotLevel = { field?: string; direction?: 'asc' | 'desc'; limit?: number }
export type TableOptions = {
  optionalMetrics?: string[]
  expandDepth?: number
  subtotals?: '' | 'top' | 'bottom'
  totalPosition?: '' | 'top' | 'bottom'
  levels?: Record<string, PivotLevel>
}
export type Definition = {
  drillPath?: string[]
  tableOptions?: TableOptions
  graph?: import('./utils/graph').Graph
  seriesColors?: Record<string, string>
  rowHeight?: number
  preset?: string
  columnStyles?: Record<string, ColumnStyle>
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
  targetLine?: { enabled: boolean; value: number; label?: string; color?: string }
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
export type NamedRange = {
  box?: Box
  id: string
  label: string
  default?: 'yesterday' | 'last_7_days' | 'last_30_days'
  relativeTo?: string
  preset?: 'previous_period' | 'week' | 'month' | 'year'
}
export type MobileFormat = Partial<Pick<Definition,
  'seriesColors' | 'columnStyles' | 'heatmap' | 'rowHeight' | 'format' | 'decimals' |
  'xFormat' | 'yFormat' | 'tooltipFormat' | 'targetLine' | 'legend' | 'preset'>>
export type MobileCell = {
  frame?: Box
  text?: { text: string; size: number; color: string }
  format?: MobileFormat
  ref: string
  height?: number
  widthPercent?: number
  title?: string
  chartTitle?: string
  style?: Partial<Definition['style']>
}
export type MobileLayout = {
  canvas?: { width: number; height: number; background: string }
  version: 1
  gap: number
  sections: { title: string; collapsed?: boolean; rows: MobileCell[][] }[]
}
export type MobilePanel = { order?: number; height?: number; hidden?: boolean }
export type Placement = Box & {
  mobileId?: string
  mobile?: MobilePanel
  chart: string
  id?: string
  rangeId?: string
  compareTo?: string
}
export type FilterDef = Box & {
  rangeId?: string
  independent?: boolean
  id: string
  field: string
  dataset: string
  type: string
  operator: string
  default: string[]
  scope: string[]
}
export type Config = {
  additive?: Record<string, string[]>
  editor: boolean
  warning: string
  datasets: Record<string, Dataset>
  charts: Record<string, Definition>
  dashboard: {
    mobileLayout?: MobileLayout
    id: string
    title: string
    timezone: string
    canvas: { width: number; height: number; background: string }
    filters: FilterDef[]
    panels: Placement[]
    dateRanges?: NamedRange[]
    texts: (Box & { mobileId?: string; text: string; color: string; size: number })[]
    datePicker: Picker
    dimensionColors?: Record<string, Record<string,string>>
    presets?: Presets
  }
}
export type Selection = {
  batch?: number
  dateRange: { start: string; end: string }
  filters: Record<string, string[]>
}
export type Row = Record<string, string | number | null>
export type Result = {
  quality?: {
    status: 'normal' | 'delayed' | 'unknown' | 'empty' | 'failed'
    reportDate?: string
    collectedAt?: string
    deadline?: string
  }
  source?: string
  receivedAt?: string
  end?: string
  rows?: Row[]
  value?: number | null
  comparisonLabel?: string
  comparisonDates?: string
  previous?: number | null
  error?: string
}
export type Props = { c: Definition; d: Dataset; end?: string; rows: Row[] }
