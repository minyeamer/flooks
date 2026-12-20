import { test } from 'node:test'
import assert from 'node:assert/strict'
import { optionKey, OptionCache } from '../src/utils/options.ts'
import type { FilterDef } from '../src/types'

test('option keys mirror scoped, independent and ordered filter conditions', () => {
  const fields = [
    { id: 'multi', operator: 'in' },
    { id: 'dates', operator: 'between' },
    { id: 'unrelated', scope: ['b'] },
    { id: 'target', scope: ['a'] },
    { id: 'child', scope: ['a'] },
  ] as FilterDef[]
  const sel = {
    dateRange: { start: '2024-01-01', end: '2024-01-02' },
    filters: {
      multi: ['b', 'a'],
      dates: ['1', '2'],
      target: ['x'],
      child: ['1'],
      unrelated: ['b'],
    },
  }
  const key = (filters = sel.filters, batch = 0) =>
    optionKey('demo', fields, fields[3], { ...sel, filters, batch })
  const a = key()
  assert.equal(
    key({ ...sel.filters, multi: ['a', 'b'], target: [], child: [], unrelated: [] }),
    a,
  )
  assert.deepEqual(sel.filters.multi, ['b', 'a'])
  assert.notEqual(key({ ...sel.filters, dates: ['2', '1'] }), a)
  assert.notEqual(key(sel.filters, 1), a)
  fields[3].independent = true
  assert.notEqual(key(), key({ ...sel.filters, child: [] }))
  const b = key()
  sel.dateRange.end = '2024-01-03'
  assert.notEqual(key(), b)
})

test('prefetch serializes, direct reads jump the queue and share in-flight work', async () => {
  const cache = new OptionCache()
  const calls: string[] = []
  let finish!: () => void
  const gate = new Promise<void>((resolve) => (finish = resolve))
  const source = (key: string) => ({
    key,
    load: async () => {
      calls.push(key)
      if (key === 'a') await gate
      return [key]
    },
  })
  cache.warm(source('a'))
  cache.warm(source('b'))
  cache.warm(source('c'))
  const pending = cache.read(source('a'))
  await cache.read(source('c'))
  assert.deepEqual(calls, ['a', 'c'])
  finish()
  await pending
  await cache.read(source('b'))
  await cache.read(source('a'))
  assert.deepEqual(calls, ['a', 'c', 'b'])
  assert.deepEqual(cache.peek('a'), ['a'])
})

test('late completions cannot replace newer values after invalidation', async () => {
  const cache = new OptionCache()
  let finish!: (v: string[]) => void
  const old = cache.read({ key: 'a', load: () => new Promise((resolve) => (finish = resolve)) })
  cache.retain(new Set(['b']))
  await cache.read({ key: 'a', load: async () => ['fresh'] })
  finish(['old'])
  await assert.rejects(old, { name: 'AbortError' })
  assert.deepEqual(cache.peek('a'), ['fresh'])
  cache.clear(['a'])
  assert.equal(cache.peek('a'), undefined)
  await cache.read({
    key: 'a',
    load: async (_, refresh) => {
      assert.equal(refresh, true)
      return []
    },
  })
  assert.deepEqual(cache.peek('a'), [])
})

test('stale values are bounded and failed reloads are retried', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100 })
  const cache = new OptionCache()
  const src = { key: 'x', load: async () => ['item'] }
  await cache.read(src)
  t.mock.timers.tick(300001)
  assert.deepEqual(cache.peek('x'), ['item'])
  await assert.rejects(
    cache.read({
      key: 'x',
      load: async () => {
        throw Error('failed')
      },
    }),
  )
  assert.equal(cache.peek('x'), undefined)
  assert.deepEqual(await cache.read(src), ['item'])
  t.mock.timers.tick(600001)
  assert.equal(cache.peek('x'), undefined)
})
