import { ReportContext } from './MobileReport'
import Modal from './Modal'
import { HiddenColumns } from './ColumnWidths'
import { useContext, useState, useLayoutEffect, useRef, type ReactElement } from 'react'
import './table.css'

export default function TableViewport({
  children,
  variant,
}: {
  children: ReactElement
  variant: 'regular' | 'pivot' | 'comparison'
}) {
  const mobile = useContext(ReportContext)?.mobile
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const viewport = ref.current!
    const table = viewport.querySelector('table')!
    const first = table.tHead!.rows[0]
    function measure() {
      // 캔버스 배율을 적용하기 전의 높이로 피벗 두 번째 행을 고정한다.
      viewport.style.setProperty('--table-head', table.tHead!.offsetHeight + 'px')
      viewport.style.setProperty('--first-row', first.offsetHeight + 'px')
      viewport.classList.toggle('scrollingColumns', viewport.scrollWidth > viewport.clientWidth)
      viewport.classList.toggle('scrollingRows', viewport.scrollHeight > viewport.clientHeight)
    }
    // 경계를 넘는 휠 입력만 잘라내고 본문 안에서는 기본 관성 스크롤을 유지한다.
    function stopAtEdge(e: WheelEvent) {
      if (!e.cancelable || e.defaultPrevented || e.ctrlKey || e.metaKey) return
      const { deltaMode, deltaX, deltaY } = e
      // 일부 브라우저는 Shift+휠을 이미 가로 이동량으로 전달한다.
      const dx = e.shiftKey && !deltaX ? deltaY : deltaX
      const dy = e.shiftKey && !deltaX ? 0 : deltaY
      const maxX = viewport.scrollWidth - viewport.clientWidth
      const maxY = viewport.scrollHeight - viewport.clientHeight
      const unit =
        deltaMode === WheelEvent.DOM_DELTA_LINE
          ? parseFloat(getComputedStyle(viewport).lineHeight) || 16
          : 1
      const page = deltaMode === WheelEvent.DOM_DELTA_PAGE
      const left = viewport.scrollLeft + dx * (page ? viewport.clientWidth : unit)
      const top = viewport.scrollTop + dy * (page ? viewport.clientHeight : unit)
      const edgeX = dx !== 0 && maxX > 0 && (left <= 0 || left >= maxX)
      const edgeY = dy !== 0 && maxY > 0 && (top <= 0 || top >= maxY)
      if (!edgeX && !edgeY) return

      e.preventDefault()
      if (dx) viewport.scrollLeft = Math.max(0, Math.min(left, maxX))
      if (dy) viewport.scrollTop = Math.max(0, Math.min(top, maxY))
    }
    const observer = new ResizeObserver(measure)
    for (const el of [viewport, table, first, table.tHead!]) observer.observe(el)
    measure()
    viewport.addEventListener('wheel', stopAtEdge, { passive: false })
    return () => {
      viewport.removeEventListener('wheel', stopAtEdge)
      observer.disconnect()
    }
  }, [mobile])
  const [hidden, hide] = useState(new Set<number>())
  const columnKey = JSON.stringify((children.props as { columns: string[] }).columns)
  useLayoutEffect(() => hide((old) => (old.size ? new Set<number>() : old)), [columnKey])
  const [options, choose] = useState<string[]>()
  const [full, expand] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const scroll = (
    <div className={'scroll tableViewport ' + variant} ref={ref}>
      {children}
    </div>
  )
  if (!mobile) return scroll
  function labels() {
    const rows = ref.current!.querySelector('thead')!.rows
    return Array.from(
      rows[rows.length - 1].cells,
      (cell) =>
        cell
          .querySelector('.resizeHandle')
          ?.getAttribute('aria-label')
          ?.replace(/ 열 너비$/, '') ||
        cell.textContent ||
        '',
    )
  }
  return (
    <div className={'phoneTable ' + variant + 'Frame'} ref={frame} data-full={full}>
      <div className="phoneTableTools">
        <button onClick={() => choose(labels())}>
          열 선택{hidden.size ? ' · ' + hidden.size + '개 숨김' : ''}
        </button>
        <button
          onClick={() => {
            const node = frame.current!
            if (full) {
              if (node.matches(':popover-open')) node.hidePopover()
              node.removeAttribute('popover')
            } else if (node.showPopover) {
              node.setAttribute('popover', 'manual')
              node.showPopover()
            }
            expand(!full)
          }}
        >
          {full ? '전체 화면 닫기' : '전체 화면'}
        </button>
      </div>
      <HiddenColumns.Provider value={hidden}>{scroll}</HiddenColumns.Provider>
      {options && (
        <Modal className="phoneSheet" aria-label="열 선택" onClose={() => choose(undefined)}>
          <h2>열 선택</h2>
          <div className="sheetBody">
            {options.map((name, i) => (
              <label key={i}>
                <input
                  type="checkbox"
                  checked={!hidden.has(i)}
                  disabled={!i}
                  onChange={() => {
                    const next = new Set(hidden)
                    if (!next.delete(i)) next.add(i)
                    hide(next)
                  }}
                />
                {name}
              </label>
            ))}
          </div>
          <div className="sheetActions">
            <button onClick={() => hide(new Set())}>모두 표시</button>
            <button className="primary" onClick={() => choose(undefined)}>
              완료
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
