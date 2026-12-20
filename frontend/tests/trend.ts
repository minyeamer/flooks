import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alignDays } from '../src/utils/trend.ts'

test('daily comparison keeps overlapping periods, missing dates and zero distinct', () => {
  const days = alignDays(['b', 'c'], ['a', 'b'], [
    { day: 'b', is_current: false, value: -1 },
    { day: 'b', is_current: true, value: 0 },
  ])
  assert.deepEqual(days, [
    { day: 'b', value: 0, priorDay: 'a', prior: null },
    { day: 'c', value: null, priorDay: 'b', prior: -1 },
  ])
})
