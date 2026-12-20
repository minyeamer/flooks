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

import { compareRange, initialComparison } from '../src/utils/date.ts'

test('comparison windows clamp the anchor and preserve inclusive length', () => {
  const range = { start: '2024-03-31', end: '2024-04-02' }
  assert.deepEqual(compareRange(range, { mode: 'month' }), {
    start: '2024-02-29',
    end: '2024-03-02',
  })
  assert.equal(
    compareRange({ start: '2024-02-29', end: '2024-02-29' }, { mode: 'year' })?.start,
    '2023-02-28',
  )
  assert.equal(compareRange(range, { mode: 'week' })?.start, '2024-03-24')
  assert.equal(compareRange(range, { mode: 'previous' })?.end, '2024-03-30')
  assert.equal(compareRange(range, { mode: 'custom', custom: '2023-12-31' })?.end, '2024-01-02')
})

test('comparison URL rejects invalid dates, future starts and unknown modes', () => {
  const read = (query: string) =>
    initialComparison(new URLSearchParams(query), { start: '2024-03-01', end: '2024-03-01' })
  for (const bad of [
    'custom&_from=2024-03-01',
    'custom&_from=2023-02-29',
    'custom',
    'constructor',
    'bogus',
  ])
    assert.equal(read('_compare=' + bad).mode, 'previous')
  assert.deepEqual(read('_compare=custom&_from=2024-02-29'), {
    mode: 'custom',
    custom: '2024-02-29',
  })
})
