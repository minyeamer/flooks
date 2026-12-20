import type { FilterDef, Selection } from '../types'

type Loader = (signal: AbortSignal, refresh: boolean) => Promise<string[]>
export type OptionSource = { key: string; load: Loader }

// backend/query.go의 옵션 조회와 같은 범위만 키에 포함한다.
export function optionKey(
  dashboard: string,
  fields: FilterDef[],
  target: FilterDef,
  sel: Selection,
) {
  const chart = target.scope?.[0] ?? ''
  const dependencies: [string, string[]][] = []
  for (const field of fields) {
    if (field.id === target.id) {
      if (target.scope?.length && !target.independent) break
      continue
    }
    if (field.scope?.length && !field.scope.includes(chart)) continue
    const values = sel.filters[field.id] ?? field.default ?? []
    if (values.length)
      dependencies.push([field.id, field.operator === 'in' ? [...values].sort() : values])
  }
  return JSON.stringify([
    dashboard,
    target.id,
    sel.dateRange.start,
    sel.dateRange.end,
    sel.batch,
    dependencies,
  ])
}

// 보고서 한 번 열기에 한정한다. 사용자가 직접 여는 목록은 배경 대기열을 건너뛴다.
export class OptionCache {
  private entries = new Map<string, { values: string[]; until: number }>()
  private pending = new Map<
    string,
    { controller: AbortController; promise: Promise<string[]> }
  >()
  private queue = new Map<string, OptionSource>()
  private background = false
  private force = new Set<string>()

  peek(key: string) {
    const saved = this.entries.get(key)
    if (saved && Date.now() < saved.until + 300_000) return saved.values
  }

  read(source: OptionSource) {
    const { key, load } = source
    this.queue.delete(key)
    const saved = this.entries.get(key)
    if (saved && saved.until > Date.now()) return Promise.resolve(saved.values)
    const active = this.pending.get(key)
    if (active) return active.promise
    const controller = new AbortController()
    const promise = load(controller.signal, this.force.has(key))
      .then((values) => {
        controller.signal.throwIfAborted()
        this.force.delete(key)
        this.entries.delete(key)
        this.entries.set(key, { values, until: Date.now() + 300_000 })
        if (this.entries.size > 32) this.entries.delete(this.entries.keys().next().value!)
        return values
      })
      .catch((error) => {
        if (!controller.signal.aborted) this.entries.delete(key)
        throw error
      })
      .finally(() => {
        if (this.pending.get(key)?.controller === controller) this.pending.delete(key)
      })
    this.pending.set(key, { controller, promise })
    return promise
  }

  warm(source: OptionSource) {
    if (this.pending.has(source.key)) return
    this.queue.set(source.key, source)
    void this.drain()
  }

  private async drain() {
    if (this.background) return
    this.background = true
    while (this.queue.size) {
      const next = this.queue.values().next().value!
      // 사전 조회 실패는 저장하지 않고 실제로 열 때 재시도한다.
      await this.read(next).catch(() => undefined)
    }
    this.background = false
  }

  retain(keys: Set<string>) {
    for (const key of this.queue.keys()) if (!keys.has(key)) this.queue.delete(key)
    for (const [key, job] of this.pending) {
      if (keys.has(key)) continue
      job.controller.abort()
      this.pending.delete(key)
    }
  }

  clear(force: string[] = []) {
    this.retain(new Set())
    this.entries.clear()
    this.force = new Set(force)
  }
}
