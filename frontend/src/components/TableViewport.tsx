import { useLayoutEffect, useRef, type ReactElement } from 'react'
import './table.css'

export default function TableViewport({
  children,
  variant,
}: {
  children: ReactElement
  variant: 'regular' | 'pivot' | 'comparison'
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const viewport = ref.current!
    const table = viewport.querySelector('table')!
    const first = table.tHead!.rows[0]
    function measure() {
      // 캔버스 배율을 적용하기 전의 높이로 피벗 두 번째 행을 고정한다.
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
    for (const el of [viewport, table, first]) observer.observe(el)
    measure()
    viewport.addEventListener('wheel', stopAtEdge, { passive: false })
    return () => {
      viewport.removeEventListener('wheel', stopAtEdge)
      observer.disconnect()
    }
  }, [])
  return (
    <div className={'scroll tableViewport ' + variant} ref={ref}>
      {children}
    </div>
  )
}
