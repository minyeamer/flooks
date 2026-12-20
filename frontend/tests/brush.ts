import test from 'node:test'
import assert from 'node:assert/strict'
import { axisSlice, nearest, windowSelection, follows } from '../src/utils/brush.ts'
import type { Config, Selection } from '../src/types'

test('구간 양끝 포함, 역방향과 축 바깥 좌표 처리', () => {
  const axis = [20, 40, 60, 80]
  const labels = ['C', 'B', 'D', 'A']
  assert.deepEqual(axisSlice(labels, nearest(axis, 100), nearest(axis, 42)), ['B', 'D', 'A'])
  assert.deepEqual(axisSlice(labels, nearest(axis, -10), 0), ['C'])
})

test('임시 기간은 누락 날짜를 포함하고 기존 선택과 원본 및 이동 기간을 보존한다', () => {
  const config = {
    dashboard: { filters: [{ id: 'day', field: 'date', dataset: 'ds' }] },
    datasets: { ds: { dateField: 'date', dimensions: { date: { label: '날짜' } } } },
    charts: {
      line: {},
      card: {},
      table: { dataset: 'ds' },
      fixed: { timeRange: { mode: 'trailing' } },
    },
  } as unknown as Config
  const start = '2025-12-31'
  const end = '2026-01-02'
  const interval = { source: 'line', start, end }
  const sel = { dateRange: { start: end, end }, filters: { day: [end] } } as Selection
  const cross = [{ source: 'table', fields: { date: [end] } }]
  assert.ok(follows(config, 'card', interval))
  assert.ok(!follows(config, 'line', interval))
  assert.ok(!follows(config, 'fixed', interval))
  const expanded = windowSelection(config, sel, { interval, cross })
  assert.deepEqual(expanded.request.dateRange, { start, end })
  const paused = windowSelection(config, sel, { interval: { ...interval, end: start }, cross })
  assert.equal(paused.paused.length, 2)
  assert.deepEqual(paused.request.filters.day, [])
  assert.deepEqual(paused.request.cross, [])
  const restored = windowSelection(config, sel, { cross })
  assert.deepEqual(restored.request.filters.day, [end])
  assert.equal(restored.request.cross.length, 1)
})
