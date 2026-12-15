import test from 'node:test'
import assert from 'node:assert/strict'
import { batches, loadBatches } from '../src/utils/queue.ts'

test('prioritize visible panels without splitting card aggregates', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
  assert.deepEqual(batches(ids, new Set(['b', 'e']), new Set(['e', 'f', 'g'])), [
    ['b', 'e'],
    ['f', 'g'],
    ['a', 'c'],
    ['d'],
  ])
  assert.deepEqual(batches(['a', 'b'], new Set(['a']), new Set(['b'])), [['b'], ['a']])
})
test('cancel pending batches when filters change', async () => {
  const abort = new AbortController()
  const seen: string[] = []
  await loadBatches([['a'], ['b'], ['c']], abort.signal, async (ids) => {
    seen.push(...ids)
    await Promise.resolve()
    abort.abort()
  })
  assert.deepEqual(seen, ['a', 'b'])
})
