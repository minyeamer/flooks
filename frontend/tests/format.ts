import { test } from 'node:test'
import assert from 'node:assert/strict'
import { format, change } from '../src/utils/format.ts'
import { shift } from '../src/utils/date.ts'
test('compact_ko', () => {
  for (const [value, label] of [
    [950, '950'],
    [3500, '3.5천'],
    [15000, '1.5만'],
    [1e6, '100만'],
    [15e6, '1,500만'],
    [1e8, '1억'],
    [-235e6, '-2.35억'],
    [1e12, '1조'],
  ])
    assert.equal(format(value, 'compact_ko'), label)
})
test('comparison', () => {
  assert.equal(format(0), '0')
  assert.equal(format(null), '데이터 없음')
  assert.equal(change(3, 0), '해당 사항 없음')
  assert.equal(change(3, 2), '▲ 50.0%')
  assert.equal(change(0.25, 0.75, 'points'), '▼ -50.00%p')
  assert.equal(shift('2026-01-01', -1), '2025-12-31')
  assert.equal(shift('2024-03-01', -1), '2024-02-29')
})
