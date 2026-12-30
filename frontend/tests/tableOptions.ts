import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flattenPivot, type Group } from '../src/utils/pivot.ts'
import { viewerChart, cleanOptions } from '../src/utils/tableOptions.ts'
import { reuse } from '../src/editor/preview.ts'
import { applyFields } from '../src/editor/fieldEdit.ts'
import type { Definition } from '../src/types'
const c = {
  type: 'pivot',
  rows: ['brand', 'day'],
  columns: ['store'],
  metrics: ['amount'],
  sort: { field: 'amount', direction: 'desc' },
  tableOptions: {
    optionalMetrics: ['roi', 'profit'],
    expandDepth: 2,
    levels: {
      brand: { field: 'roi', direction: 'desc', limit: 1 },
      day: { field: 'day', direction: 'asc' },
    },
  },
} as Definition
test('viewer metrics are allowlisted and never mutate shared settings', () => {
  const original = structuredClone(c)
  const selected = viewerChart(c, {
    ...c.tableOptions,
    optionalMetrics: ['roi', 'amount', 'secret'],
  })
  assert.deepEqual(selected.metrics, ['amount', 'roi'])
  assert.deepEqual(c, original)
  assert.deepEqual(viewerChart(c, {}).metrics, ['amount'])
  assert.equal(
    cleanOptions(c, { ...c.tableOptions, optionalMetrics: [] }).levels?.brand.field,
    undefined,
  )
  const hidden = viewerChart(c, { ...c.tableOptions, optionalMetrics: [] })
  assert.deepEqual(hidden.metrics, ['amount'])
  assert.equal(hidden.tableOptions?.levels?.brand.field, 'roi')
  const edit = applyFields(c, {
    type: 'pivot',
    rows: ['brand'],
    columns: ['day', 'store'],
    metrics: ['amount', 'roi'],
  }).next
  assert.deepEqual(edit.tableOptions?.optionalMetrics, ['profit'])
  assert.equal(edit.tableOptions?.expandDepth, 1)
  assert.equal(edit.tableOptions?.levels?.day, undefined)
  assert.equal(edit.tableOptions?.levels?.brand.field, 'roi')
})
test('pivot ranks by recomputed ratio across all columns, limits siblings and emits one subtotal per expanded parent', () => {
  const tree = new Map<string, Group>()
  function add(path: string[], roi: number, each: number) {
    const g: Group = {
      path,
      total: { roi },
      cells: new Map([
        ['east', { roi: each }],
        ['west', { roi: each }],
      ]),
      children: new Set(),
    }
    tree.set(JSON.stringify(path), g)
    if (path.length)
      tree.get(JSON.stringify(path.slice(0, -1)))!.children.add(JSON.stringify(path))
    return g
  }
  const root = add([], 0, 0)
  add(['A'], 0.1, 0.9)
  add(['B'], 0.6, 0.5)
  add(['B', '02'], 0.3, 0.3)
  add(['B', '01'], 0.9, 0.9)
  const chart = viewerChart(c, { ...c.tableOptions, subtotals: 'top' })
  const result = flattenPivot(tree, root, chart, () => false)
  assert.deepEqual(
    result.visible.map((g) => g.path),
    [['B'], ['B', '01'], ['B', '02']],
  )
  assert.equal(result.subtotals.size, 1)
  assert.equal(result.visible[0].total?.roi, 0.6)
  const collapsed = flattenPivot(tree, root, chart, () => true)
  assert.deepEqual(
    collapsed.visible.map((g) => g.path),
    [['B']],
  )
  assert.equal(collapsed.subtotals.size, 0)
  const after = flattenPivot(
    tree,
    root,
    viewerChart(c, { ...c.tableOptions, subtotals: 'bottom' }),
    () => false,
    { field: 'brand', direction: 'asc' },
  )
  assert.deepEqual(
    after.visible.map((g) => g.path),
    [['A']],
  )
  const bottom = flattenPivot(
    tree,
    root,
    viewerChart(c, { ...c.tableOptions, subtotals: 'bottom' }),
    () => false,
  )
  assert.deepEqual(bottom.visible.at(-1)?.path, ['B'])
})
test('preview only reuses available fields and never treats row aggregates as detail', () => {
  const data = {
    rows: [
      { _depth: 2, _pivot_total: 1 },
      { _depth: 2, _pivot_total: 0 },
    ],
  }
  assert.equal(reuse({ ...c, tableOptions: undefined }, c, data), undefined)
  assert.equal(
    reuse(c, { ...c, type: 'table', rows: ['brand', 'day', 'store'], columns: [] }, data)?.rows
      ?.length,
    1,
  )
})
