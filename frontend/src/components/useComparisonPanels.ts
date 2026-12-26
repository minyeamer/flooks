import { useEffect, useMemo, useState } from 'react'
import type { Config } from '../types'

// 첫 비교 표는 즉시 조회하고 나머지는 화면에 가까워질 때 한 번만 활성화한다.
export function useComparisonPanels(
  config: Config,
  keys: string[],
  editing: boolean,
  mobile = false,
  visible?: Set<string>,
) {
  const deferred = useMemo(
    () =>
      keys
        .filter((_, i) => {
          const p = config.dashboard.panels[i]
          return p.compareTo && config.charts[p.chart].type === 'table'
        })
        .slice(1),
    [config, keys],
  )
  const [seen, set] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    if (editing || !deferred.length || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting)
        if (!visible.length) return
        for (const e of visible) observer.unobserve(e.target)
        set(
          (prev) =>
            new Set([...prev, ...visible.map((e) => (e.target as HTMLElement).dataset.panel!)]),
        )
      },
      { rootMargin: '120px 0px' },
    )
    for (const el of document.querySelectorAll<HTMLElement>('section[data-panel]')) {
      if (deferred.includes(el.dataset.panel!)) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [deferred, editing, mobile, visible])
  return (key: string) =>
    typeof IntersectionObserver !== 'undefined' && deferred.includes(key) && !seen.has(key)
}
