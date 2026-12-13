import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialRange } from '../src/utils/date.ts'

test('Korean midnight changes the root date but leaves explicit dates alone', () => {
  const zone = 'Asia/Seoul'
  const fixed = { start: '2000-02-28', end: '2000-02-29' }
  for (const [instant, day] of [
    ['2024-02-29T14:59:59Z', '2024-02-28'],
    ['2024-02-29T15:00:00Z', '2024-02-29'],
    ['2024-12-31T15:00:00Z', '2024-12-31'],
  ]) {
    const now = new Date(instant)
    assert.deepEqual(initialRange(new URLSearchParams(), zone, now), { start: day, end: day })
    assert.deepEqual(initialRange(new URLSearchParams(fixed), zone, now), fixed)
  }
})
