import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { batches, loadBatches } from '../utils/queue'
import { comparisons, compareRange, type Comparison } from '../utils/date'
import type { Selection, Result, Config } from '../types'
import type { Cross } from '../utils/cross'

export type Job = {
  key: string
  chart: string
  selection: Selection & { cross: Cross[] }
  choice?: Comparison
}
type Refresh = { retry?: string[]; force?: boolean }

// 다른 기간이 변경되어도 진행 중인 조회와 완료된 결과를 유지한다.
export function usePanelData(config: Config, jobs: Job[], refresh: Refresh) {
  const [data, show] = useState<Record<string, Result>>({})
  const current = useRef(
    new Map<
      string,
      { signature: string; chart: string; controller: AbortController; result?: Result }
    >(),
  )
  const last = useRef<Refresh>(undefined)
  useEffect(
    () => () => {
      for (const op of current.current.values()) op.controller.abort()
      current.current.clear()
    },
    [],
  )
  useEffect(() => {
    const explicit = last.current !== refresh
    last.current = refresh
    const reused: Record<string, Result> = {}
    if (explicit && refresh.force) {
      for (const op of current.current.values()) op.controller.abort()
      current.current.clear()
    }
    const requests = new Map<string, Job[]>()
    const controller = new AbortController()
    const changed = new Set<string>()
    const old = new Set([...current.current.values()].map((x) => x.controller))
    for (const job of jobs) {
      const signature = JSON.stringify([job.selection, job.choice])
      if (
        current.current.get(job.key)?.signature === signature &&
        !(explicit && (refresh.force || refresh.retry?.includes(job.key)))
      )
        continue
      changed.add(job.key)
      const matching = Array.from(current.current.values()).find(
        (op) => op.chart === job.chart && op.signature === signature,
      )
      if (matching && !(explicit && refresh.retry?.includes(job.key))) {
        current.current.set(job.key, matching)
        if (matching.result) reused[job.key] = matching.result
        continue
      }
      current.current.set(job.key, { controller, signature, chart: job.chart })
      const group = requests.get(signature) ?? []
      group.push(job)
      requests.set(signature, group)
    }
    if (!changed.size) return
    for (const op of current.current.values()) old.delete(op.controller)
    for (const op of old) op.abort()
    show((prev) => ({
      ...Object.fromEntries(Object.entries(prev).filter(([k]) => !changed.has(k))),
      ...reused,
    }))
    const visible = new Set<string>()
    for (const node of document.querySelectorAll<HTMLElement>('article section[data-chart]')) {
      const rect = node.getBoundingClientRect()
      if (rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth)
        visible.add(node.dataset.chart!)
    }
    const work = [...requests.values()].flatMap((group) => {
      const ids = [...new Set(group.map((j) => j.chart))]
      return batches(
        ids,
        new Set(ids.filter((id) => config.charts[id].type === 'scorecard')),
        visible,
      ).map((list) => ({ list, group: group.filter((j) => list.includes(j.chart)) }))
    })
    void loadBatches(work, controller.signal, async ({ list, group }) => {
      const { selection, choice } = group[0]
      const period = choice && compareRange(selection.dateRange, choice)
      const signature = JSON.stringify([selection, choice])
      const live = () =>
        Array.from(current.current).filter(
          ([, op]) =>
            op.controller === controller &&
            op.signature === signature &&
            list.includes(op.chart),
        )
      if (!live().length) return
      let results: Record<string, Result>
      try {
        results = await api(
          'query',
          {
            dashboard: config.dashboard.id,
            charts: list,
            ...selection,
            compareStart: choice && choice.mode !== 'previous' ? period?.start : undefined,
            refresh: explicit && !!refresh.force,
          },
          controller.signal,
        )
      } catch (e) {
        results = Object.fromEntries(list.map((id) => [id, { error: (e as Error).message }]))
      }
      if (controller.signal.aborted) return
      const updates: Record<string, Result> = {}
      for (const [key, j] of live()) {
        const result = results[j.chart] ?? { error: 'Missing chart result' }
        if (period && choice) {
          result.comparisonLabel = comparisons[choice.mode]
          result.comparisonDates =
            period.start === period.end ? period.start : period.start + ' – ' + period.end
        }
        j.result = result
        updates[key] = result
      }
      show((prev) => ({ ...prev, ...updates }))
    })
  }, [config, JSON.stringify(jobs), refresh])
  return data
}
