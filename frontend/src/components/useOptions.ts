import { useEffect, useMemo, useState } from 'react'
import type { Config, Selection } from '../types'
import { api } from '../api'
import { OptionCache, optionKey } from '../utils/options'

export function useOptions(
  config: Config,
  sel: Selection,
  editing: boolean,
  selections: Record<string, Selection> = {},
  selector = 'article [data-options]',
) {
  const { dashboard: d } = config
  const [generation, reset] = useState(0)
  const [revision, bump] = useState(0)
  const cache = useMemo(() => new OptionCache(), [config, generation])
  const sources = useMemo(
    () =>
      Object.fromEntries(
        d.filters
          .filter((f) => f.type !== 'text')
          .map((f) => {
            const active = selections[f.rangeId || d.datePicker.rangeId || 'primary'] ?? sel
            return [
              f.id,
              {
                key: optionKey(d.id, d.filters, f, active),
                load: async (signal: AbortSignal, refresh: boolean) => {
                  const rows = await api<{ choice: string }[]>(
                    'values',
                    { dashboard: d.id, filter: f.id, ...active, refresh },
                    signal,
                  )
                  return rows.map((row) => row.choice).filter(Boolean)
                },
              },
            ] as const
          }),
      ),
    [d, sel, selections],
  )

  useEffect(() => {
    const invalidate = () => {
      cache.clear()
      reset((n) => n + 1)
    }
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('flooks-session') : null
    if (channel) channel.onmessage = invalidate
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) invalidate()
    }
    window.addEventListener('pageshow', restore)
    return () => {
      channel?.close()
      window.removeEventListener('pageshow', restore)
      cache.clear()
    }
  }, [cache])

  useEffect(() => {
    const keys = Object.values(sources).map((s) => s.key)
    cache.retain(new Set(editing ? [] : keys))
    if (editing) return
    const observer = new IntersectionObserver((entries) => {
      for (const item of entries) {
        if (!item.isIntersecting) continue
        cache.warm(sources[(item.target as HTMLElement).dataset.options!])
        observer.unobserve(item.target)
      }
    })
    let count = 0
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      const r = el.getBoundingClientRect()
      if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth)
        observer.observe(el)
      else if (count++ < 2) cache.warm(sources[el.dataset.options!])
    }
    return () => observer.disconnect()
  }, [cache, sources, editing, revision, selector])

  return {
    cache,
    sources,
    generation: generation + revision,
    refreshOptions: () => {
      bump((n) => n + 1)
      cache.clear(Object.values(sources).map((s) => s.key))
    },
  }
}
