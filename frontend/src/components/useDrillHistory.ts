import { useEffect, useRef, useState } from 'react'
import type { Step } from '../utils/explore'

type Level = { path: Step[]; group: string }

// The browser holds only an opaque session ID and level. Filters and values stay in memory.
let nextID = 0
export function useDrillHistory(initial: Level, close: () => void) {
  const [current, show] = useState(initial)
  const [session] = useState(() => 'level-' + ++nextID)
  const levels = useRef([initial])
  const index = useRef(0)
  const closing = useRef(close)
  closing.current = close
  function push(depth: number) {
    history.pushState({ drill: session, depth }, '')
  }
  useEffect(() => {
    if (history.state?.drill !== session) push(0)
    function pop(e: PopStateEvent) {
      if (e.state?.drill !== session) {
        closing.current()
        return
      }
      const level = levels.current[e.state.depth]
      if (level) {
        index.current = e.state.depth
        show(level)
      }
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [session])
  function move(next: Level) {
    if (next.path.length > current.path.length) {
      index.current++
      levels.current.length = index.current
      push(index.current)
    }
    levels.current[index.current] = next
    show(next)
  }
  function back(count = 1) {
    if (history.state?.drill === session) history.go(-count)
    else close()
  }
  function dismiss() {
    if (history.state?.drill === session) history.go(-index.current - 1)
    close()
  }
  return { current, move, back, dismiss, depth: index.current }
}
