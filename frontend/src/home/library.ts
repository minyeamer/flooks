import { graphs } from '../utils/graph.ts'
import { api } from '../api.ts'
import type { Config, Dataset, Definition } from '../types'

export const labels = {
  report: '리포트',
  dashboard: '대시보드',
  chart: '차트',
  dataset: '데이터셋',
}
export type Kind = keyof typeof labels
export const types: Record<string, string> = {
  scorecard: '스코어카드',
  line: '선 그래프',
  bar: '막대그래프',
  table: '표',
  pivot: '피벗 표',
}
export type Board = Config['dashboard']
export const reportIcons = {
  dashboard: '대시보드',
  chart: '차트',
  dataset: '데이터',
  favorites: '별',
  report: '문서',
}
export type ReportItem = { label?: string; section?: string; icon?: keyof typeof reportIcons }
export type ReportBinding = { label: string; targets: Record<string, string> }
export type Report = {
  bindings?: ReportBinding[]
  id: string
  title: string
  dashboards: string[]
  items?: Record<string, ReportItem>
}
export type Resource = Report | Board | Definition | (Dataset & { id: string })
export type Entry = {
  kind: Kind
  id: string
  name: string
  key: string
  data: Resource
  info: string
}
export type Library = {
  access?: import('../Access').AccessList
  entries: Entry[]
  editor: boolean
  admin: boolean
  sharing?: boolean
  shared?: boolean
  revision: string
  datasets: Config['datasets']
}

export function readList(key: string): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(storagePrefix + key) || '[]')
    if (Array.isArray(data)) return data.filter((v) => typeof v === 'string')
  } catch {}
  return []
}
export function storeList(key: string, list: string[]) {
  try {
    localStorage.setItem(storagePrefix + key, JSON.stringify(list))
  } catch {}
}
export function visit(key: string) {
  storeList('recent', [key, ...readList('recent').filter((v) => v !== key)].slice(0, 20))
}
export function link(kind: Kind, id: string) {
  return kind === 'dashboard' || kind === 'report'
    ? '?' + kind + '=' + encodeURIComponent(id)
    : '?home=' + kind + '&id=' + encodeURIComponent(id)
}
export function matches(entry: Entry, query: string) {
  return [entry.id, entry.name, entry.info].some((s) =>
    s.toLowerCase().includes(query.trim().toLowerCase()),
  )
}
export function blank(id: string, title: string, width: number, height: number) {
  return {
    id,
    title,
    timezone: 'Asia/Seoul',
    defaultDateRange: 'yesterday',
    canvas: { width, height, background: '#ffffff' },
    panels: [],
  }
}

export function imported(kind: Kind, input: unknown) {
  const rows = kind === 'chart' && Array.isArray(input) ? input : [input]
  if (
    !rows.length ||
    rows.some((v) => !v || typeof v.id !== 'string' || !/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(v.id))
  )
    throw Error('유효한 ID가 있는 JSON 파일을 선택하세요.')
  return rows.map((data) => ({ resource: kind, action: 'create', data }))
}

export async function loadLibrary(token: string): Promise<Library> {
  const responses = await Promise.all(
    ['dashboards', 'charts', 'datasets', 'reports'].map((path) =>
      fetch('/api/v1/' + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} }),
    ),
  )
  const [boards, charts, datasets, reports] = (await Promise.all(
    responses.map(async (r) => {
      const value = await r.json()
      if (!r.ok) throw Error(value.error)
      return value
    }),
  )) as [Record<string, Board>, Config['charts'], Config['datasets'], Record<string, Report>]
  const headers = responses[0].headers
  const tag = headers.get('ETag')
  if (!tag || responses.some((r) => r.headers.get('ETag') !== tag))
    throw Error('목록을 불러오는 중 설정이 변경되었습니다. 새로고침하세요.')
  const editable = new Set(headers.get('X-Flooks-Editable')?.split(','))
  const shared = headers.has('X-Flooks-Shared')
  const entries: Entry[] = []
  function append(kind: Kind, data: Resource, title: string, info: string) {
    entries.push({
      kind,
      id: data.id,
      key: kind + '/' + data.id,
      name: title || data.id,
      data,
      info,
    })
  }
  for (const r of Object.values(reports))
    append('report', r, r.title, `대시보드 ${r.dashboards.length}개`)
  for (const d of Object.values(boards))
    append(
      'dashboard',
      d,
      d.title,
      `차트 ${d.panels.length}개 · ${d.canvas.width} × ${d.canvas.height}${shared ? (editable.has(d.id) ? ' · 편집' : ' · 보기') : ''}`,
    )
  for (const c of Object.values(charts)) {
    const ds = datasets[c.dataset]
    append(
      'chart',
      c,
      c.title || ds.metrics?.[c.metric]?.label,
      `${c.graph ? graphs[c.graph] : types[c.type]} · ${ds.name || c.dataset}`,
    )
  }
  for (const [id, d] of Object.entries(datasets))
    append(
      'dataset',
      { ...d, id },
      d.name,
      `차원 ${Object.keys(d.dimensions).length}개 · 지표 ${Object.keys(d.metrics || {}).length}개`,
    )
  return {
    access: headers.has('X-Flooks-Sharing')
      ? await api<import('../Access').AccessList>('access')
      : undefined,
    entries,
    shared,
    sharing: headers.has('X-Flooks-Sharing'),
    editor: headers.has('X-Flooks-Editor'),
    admin: headers.has('X-Flooks-Dataset-Write'),
    revision: tag.replaceAll('"', ''),
    datasets,
  }
}

let storagePrefix = 'flooks.'
export function setAccountStorage(email: string) {
  storagePrefix = 'flooks.' + email + '.'
}

// Transfer personal view selections within this tab without publishing them in links.
export function localConditions(
  report: string,
  board: string,
  token: string,
  params?: URLSearchParams,
) {
  const key = storagePrefix + 'report.' + report + '.' + board + '.' + token
  try {
    if (params) sessionStorage.setItem(key, params.toString())
    return new URLSearchParams(sessionStorage.getItem(key) || '')
  } catch {
    return new URLSearchParams()
  }
}
