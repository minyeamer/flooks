import type { Definition, MobileFormat } from '../types'
import { readFields } from './gallery.ts'
import { cells, freeLayout } from './freeLayout.ts'
import { fieldProblem } from './preview.ts'
import type { Draft, Session } from './model'

export type Finding = {
  severity: 'error' | 'warning' | 'info'
  key: string
  chart: string
  label: string
  message: string
  tab: '데이터' | '스타일' | '배치'
  mobile: boolean
}

function fields(c: Definition) {
  const { rows, columns, metrics } = readFields(c)
  return [...rows, ...columns, ...metrics, ...(c.tableOptions?.optionalMetrics || [])]
}

// Only inspect placements in this draft. Usage is a count, never a list of other reports.
export function inspectDraft(s: Session, draft: Draft) {
  const found: Finding[] = []
  const board = s.resolved
  const layout = freeLayout(draft, board.id, board.canvas.background)
  const mobile = new Map(cells(layout).map((cell) => [cell.ref, cell]))
  const seen = new Set<string>()
  for (const item of draft.items) {
    if (!item.box.chart) continue
    const id = item.box.chart
    const c = draft.charts[id]
    const d = s.datasets[c.dataset]
    const old = s.document.charts[id] ?? s.availableCharts?.[id]
    const cell = mobile.get(item.key)
    const label = c.title || d.metrics[c.metric]?.label || id
    function add(
      severity: Finding['severity'],
      message: string,
      tab: Finding['tab'] = '데이터',
      phone = false,
    ) {
      found.push({
        severity,
        message,
        key: item.key,
        chart: id,
        label,
        tab,
        mobile: phone || !!item.box.mobileOnly,
      })
    }
    const active = new Set(fields(c))
    function styles(format: MobileFormat, phone: boolean) {
      const keys = new Set([
        ...Object.keys(format.columnStyles || {}),
        ...Object.keys(format.heatmap || {}),
      ])
      for (const k of keys) {
        if (!d.metrics[k] && !d.dimensions[k])
          add('error', '삭제된 필드의 서식 · ' + k, '스타일', phone)
        else if (!active.has(k))
          add('warning', '표시되지 않는 필드의 서식 · ' + k, '스타일', phone)
      }
    }
    if (!seen.has(id)) {
      seen.add(id)
      const problem = fieldProblem(c, d)
      if (problem) {
        const missing = [...active].filter((k) => k && !d.metrics[k] && !d.dimensions[k])
        add('error', problem + (missing.length ? ' · ' + missing.join(', ') : ''))
      }
      const metrics = [...readFields(c).metrics, ...(c.tableOptions?.optionalMetrics || [])]
      for (const k of c.tableOptions?.optionalMetrics || [])
        if (!d.metrics[k]) add('error', '선택 지표를 확인하세요 · ' + k)
      for (const k of [...(c.drillPath || []), ...(c.filters || []).map((f) => f.field)])
        if (!d.dimensions[k]) add('error', '측정기준을 찾을 수 없습니다 · ' + k)
      const sort = c.sort?.field
      if (sort && !d.metrics[sort] && !(c.type === 'table' && c.rows.includes(sort)))
        add('error', '정렬 기준을 다시 선택하세요 · ' + sort)
      for (const [k, level] of Object.entries(c.tableOptions?.levels || {}))
        if (
          !c.rows.includes(k) ||
          (level.field &&
            level.field !== k &&
            (!metrics.includes(level.field) || !d.metrics[level.field]))
        )
          add('error', '피벗 정렬을 확인하세요 · ' + k + ' / ' + (level.field || k))
      styles(c, false)
      if (old && JSON.stringify(old) !== JSON.stringify(c)) {
        const removed = fields(old).filter((k) => !active.has(k) || old.dataset !== c.dataset)
        if (removed.length)
          add(
            'info',
            '제외한 필드 · ' +
              removed
                .map(
                  (k) =>
                    s.datasets[old.dataset]?.metrics[k]?.label ||
                    s.datasets[old.dataset]?.dimensions[k]?.label ||
                    k,
                )
                .join(', '),
          )
        const local = draft.items.filter((i) => i.box.chart === id).length
        const other = Math.max(
          0,
          (s.usage[id] || 0) - s.document.dashboard.panels.filter((p) => p.chart === id).length,
        )
        if (local + other > 1)
          add(
            'warning',
            `공유 차트 변경 · 이 대시보드 ${local}곳, 다른 대시보드 ${other}곳의 배치에 적용됩니다.`,
          )
      }
    }
    if (cell?.format) styles(cell.format, true)
    if (!cell?.frame || !layout.canvas) continue
    const { x, y, width, height } = cell.frame
    const scale = Math.min(1, 360 / layout.canvas.width)
    const card = c.type === 'scorecard'
    const font = { ...c.style, ...cell.style }
    const title = cell.chartTitle ?? label
    const minHeight = card
      ? (font.titleSize || 14) +
        (font.valueSize || 22) +
        (c.comparison ? font.comparisonSize || 12 : 0) +
        2 * (font.padding ?? 8)
      : 144
    if (
      x < 0 ||
      y < 0 ||
      x + width > layout.canvas.width ||
      y + height > layout.canvas.height ||
      width * scale < (card ? 112 : 200) ||
      height < minHeight ||
      (card &&
        [...title].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 1 : 0.56), 0) *
          (font.titleSize || 14) +
          2 * (font.padding ?? 8) >
          width)
    )
      add(
        'warning',
        `360px 화면에서 내용이 잘릴 수 있습니다 · ${width} × ${height}px`,
        '배치',
        true,
      )
  }
  return found
}

// Server validation identifies a chart as "[index] id: ...". Only resolve IDs in this draft.
export function validationTarget(draft: Draft, error: unknown): Finding | undefined {
  if (typeof error !== 'string') return
  const id = /\[\d+\] ([\w-]+):/.exec(error)?.[1]
  if (!id) return
  const item = draft.items.find((i) => i.box.chart === id)
  if (!item) return
  return {
    severity: 'error',
    key: item.key,
    chart: id,
    label: draft.charts[id].title || id,
    mobile: !!item.box.mobileOnly,
    tab: '데이터',
    message: '차트 설정을 확인하세요.',
  }
}
