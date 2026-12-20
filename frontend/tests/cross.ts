import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accepts, cellPick, matches, toggleCross } from '../src/utils/cross.ts'
import type { Definition, Config } from '../src/types'

const chart = { id: 'source', dataset: 'one' } as Definition
const pick = (name: string) => cellPick(chart, ['name'], { name })!
test('pivot cells use dimension paths, never the metric or a missing label', () => {
  assert.equal(cellPick(chart, ['name', 'store'], { name: 'a', store: null }), undefined)
  const p = cellPick(chart, ['name', 'store'], { name: 'a', store: 0, amount: 10 })!
  assert.deepEqual(p.fields, { name: ['a'], store: ['0'] })
  assert.deepEqual(toggleCross([pick('b')], p, true), [p])
  assert.deepEqual(toggleCross([p], p, false), [])
  assert.deepEqual(toggleCross([{ ...p, source: 'another' }], p, true), [p])
})
test('modifier adds and removes values without losing other charts', () => {
  const other = { ...pick('b'), source: 'other' }
  const list = toggleCross([other, pick('a')], pick('b'), true)
  assert.ok(matches(list[1], pick('a')))
  assert.deepEqual(list[1].fields.name, ['a', 'b'])
  assert.deepEqual(toggleCross(list, pick('b'), true), [other, pick('a')])
})
test('source, unrelated datasets and partial mappings stay unchanged', () => {
  const config = {
    charts: {
      source: chart,
      a: { dataset: 'one' },
      b: { dataset: 'one' },
      c: { dataset: 'two' },
    },
    dashboard: { filters: [{ field: 'store', scope: ['source', 'a'] }] },
  } as unknown as Config
  const p = cellPick(chart, ['name', 'store'], { name: 'a', store: 0 })!
  assert.deepEqual(
    Object.keys(config.charts).filter((id) => accepts(config, id, p)),
    ['a'],
  )
  assert.equal(accepts(config, 'b', pick('a')), true)
})
