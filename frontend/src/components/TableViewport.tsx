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
    const observer = new ResizeObserver(measure)
    for (const el of [viewport, table, first]) observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [])
  return (
    <div className={'scroll tableViewport ' + variant} ref={ref}>
      {children}
    </div>
  )
}
