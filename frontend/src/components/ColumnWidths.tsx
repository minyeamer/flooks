import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type ComponentPropsWithoutRef,
} from 'react'

export const HiddenColumns = createContext<Set<number>>(new Set())
type Widths = Map<string, number>
type Session = { widths: Widths; set: (widths: Widths) => void }
const SessionContext = createContext<Session | null>(null)
const Columns = createContext<string[]>([])
const min = 48
const max = 1200

// 패널을 다시 조회해도 유지하고 대시보드에서 나가면 폐기한다.
export function ColumnSession({ children }: { children: ReactNode }) {
  const [widths, set] = useState<Widths>(() => new Map())
  return <SessionContext.Provider value={{ widths, set }}>{children}</SessionContext.Provider>
}

export function ResetWidths() {
  const session = useContext(SessionContext)
  if (!session?.widths.size) return null
  return (
    <button type="button" className="resetWidths" onClick={() => session.set(new Map())}>
      열 너비 초기화
    </button>
  )
}

export function ColumnTable({
  columns,
  defaults,
  children,
  ...props
}: ComponentPropsWithoutRef<'table'> & {
  columns: string[]
  defaults?: (number | undefined)[]
}) {
  const session = useContext(SessionContext)
  const table = useRef<HTMLTableElement>(null)
  const hidden = useContext(HiddenColumns)
  const enabled = !!session
  useLayoutEffect(() => {
    if (!enabled) return
    const observer = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const cell = target as HTMLTableCellElement
        cell
          .querySelector('.resizeHandle')
          ?.setAttribute('aria-valuenow', String(cell.offsetWidth))
      }
    })
    const rows = table.current!.tHead!.rows
    for (const cell of Array.from(rows[rows.length - 1].cells)) observer.observe(cell)
    return () => observer.disconnect()
  }, [enabled, columns])
  const fixed = session && columns.some((key) => session.widths.has(key))
  const sizes = columns.map(
    (key, i) => session?.widths.get(key) || defaults?.[i] || (fixed ? 100 : undefined),
  )
  return (
    <Columns.Provider value={columns}>
      <table
        {...props}
        ref={table}
        data-sized={!!fixed}
        style={
          fixed
            ? {
                width: sizes.reduce<number>((sum, v) => sum + (v || 0), 0),
                tableLayout: 'fixed',
              }
            : undefined
        }
      >
        {(fixed || defaults || hidden.size > 0) && (
          <colgroup>
            {columns.map((key, i) => (
              <col
                key={key}
                style={{ width: sizes[i], visibility: hidden.has(i) ? 'collapse' : undefined }}
              />
            ))}
          </colgroup>
        )}
        {children}
      </table>
    </Columns.Provider>
  )
}

function autoWidth(th: HTMLTableCellElement, values?: () => Iterable<unknown>, extra = 0) {
  const table = th.closest('table')!
  const idx = th.cellIndex
  const ctx = document.createElement('canvas').getContext('2d')!
  function font(el: Element) {
    const style = getComputedStyle(el)
    ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
  }
  font(th.querySelector('button') ?? th)
  let width = ctx.measureText(th.textContent ?? '').width + 30
  // 피벗의 상위 헤더는 같은 그룹의 다른 열 너비를 제외한 만큼만 확보한다.
  if (table.tHead!.rows.length > 1) {
    let start = 0
    for (const cell of Array.from(table.tHead!.rows[0].cells)) {
      if (idx < start + cell.colSpan) {
        font(cell)
        width = Math.max(
          width,
          ctx.measureText(cell.textContent ?? '').width +
            20 -
            (cell.offsetWidth - th.offsetWidth),
        )
        break
      }
      start += cell.colSpan
    }
  }
  const body = table.tBodies[0]
  font(body.rows[0]?.cells[idx] ?? table)
  const data = values ? values() : Array.from(body.rows, (row) => row.cells[idx].textContent)
  for (const text of data) {
    width = Math.max(width, ctx.measureText(String(text ?? '')).width + 22 + extra)
    if (width >= 640) return 640
  }
  const total = table.tFoot?.rows[0]
  if (total) {
    const cell = total.cells[Math.max(0, idx - total.cells[0].colSpan + 1)]
    font(cell)
    width = Math.max(width, (ctx.measureText(cell.textContent ?? '').width + 24) / cell.colSpan)
  }
  return Math.min(640, Math.ceil(width))
}

type Drag = { pointer: number; start: number; width: number; scale: number; before: Widths }
export function ResizeHandle({
  label,
  values,
  extra,
}: {
  label: string
  values?: () => Iterable<unknown>
  extra?: number
}) {
  const session = useContext(SessionContext)
  const columns = useContext(Columns)
  const drag = useRef<Drag | null>(null)
  if (!session) return null
  const { widths, set } = session
  function resize(th: HTMLTableCellElement, width: number) {
    const next = new Map(widths)
    const cells = (th.parentElement as HTMLTableRowElement).cells
    // 처음 조절 시 나머지 열의 자동 계산 너비를 고정한다.
    columns.forEach((key, i) => {
      if (!next.has(key)) next.set(key, cells[i].offsetWidth)
    })
    const size = Math.max(min, Math.min(max, Math.round(width)))
    next.set(columns[th.cellIndex], size)
    set(next)
  }
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={label + ' 열 너비'}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className="resizeHandle"
      title="드래그 또는 ← →로 조절 · 더블클릭 또는 Enter로 자동 맞춤 · Home으로 전체 너비 초기화"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.stopPropagation()
        const el = e.currentTarget,
          th = el.closest('th')!
        el.setPointerCapture(e.pointerId)
        drag.current = {
          pointer: e.pointerId,
          start: e.clientX,
          width: th.offsetWidth,
          scale: th.getBoundingClientRect().width / th.offsetWidth,
          before: widths,
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || e.pointerId !== d.pointer) return
        resize(e.currentTarget.closest('th')!, d.width + (e.clientX - d.start) / d.scale)
      }}
      onPointerCancel={() => {
        if (drag.current) set(drag.current.before)
        drag.current = null
      }}
      onLostPointerCapture={() => {
        drag.current = null
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation()
        const th = e.currentTarget.closest('th')!
        resize(th, autoWidth(th, values, extra))
      }}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Enter', 'Home'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        const th = e.currentTarget.closest('th')!
        if (e.key === 'Home') set(new Map())
        else if (e.key === 'Enter') resize(th, autoWidth(th, values, extra))
        else
          resize(th, th.offsetWidth + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 32 : 8))
      }}
    />
  )
}
