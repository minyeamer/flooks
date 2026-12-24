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
      viewport.classList.toggle('scrollingRows', viewport.scrollHeight > viewport.clientHeight)
    }
    // 경계를 넘는 휠 입력만 잘라내고 본문 안에서는 기본 관성 스크롤을 유지한다.
    function stopAtEdge(e: WheelEvent) {
      if (!e.cancelable || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return
      const { deltaMode, deltaX, deltaY } = e
      if (!deltaY || Math.abs(deltaX) > Math.abs(deltaY)) return
      const max = viewport.scrollHeight - viewport.clientHeight
      if (max <= 0) return

      let unit = 1
      if (deltaMode === WheelEvent.DOM_DELTA_LINE)
        unit = parseFloat(getComputedStyle(viewport).lineHeight) || 16
      else if (deltaMode === WheelEvent.DOM_DELTA_PAGE) unit = viewport.clientHeight
      const next = viewport.scrollTop + deltaY * unit
      if (next > 0 && next < max) return

      e.preventDefault()
      viewport.scrollTop = next <= 0 ? 0 : max
      if (deltaX) viewport.scrollLeft += deltaX * unit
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
