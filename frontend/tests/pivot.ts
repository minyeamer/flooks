import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextOrder, sortSiblings, type Group } from '../src/utils/pivot.ts'

function group(name: string | null, ratio?: number | null): Group {
  return {
    path: [name],
    cells: new Map(ratio === undefined ? [] : [['shop', { ratio }]]),
    children: new Set(),
  }
}

test('pivot order cycles independently for each column path and metric', () => {
  const desc = nextOrder(undefined, 'ratio', 'shop')
  assert.equal(desc?.direction, 'desc')
  const asc = nextOrder(desc, 'ratio', 'shop')
  assert.equal(asc?.direction, 'asc')
  assert.equal(nextOrder(asc, 'ratio', 'shop'), undefined)
  assert.equal(nextOrder(asc, 'ratio', 'other')?.direction, 'desc')
  assert.equal(nextOrder(asc, 'units', 'shop')?.direction, 'desc')
})

test('pivot uses selected subtotals, stable ties and missing values last in both directions', () => {
  const rows = [
    group('Z', 0.1),
    group('A', 0.1),
    group('X'),
    group('B', 0),
    group('C', null),
    group('D', 0.8),
  ]
  rows[0].cells.set('other', { ratio: 1 })
  rows[0].children.add('child')
  const desc = nextOrder(undefined, 'ratio', 'shop')
  sortSiblings(rows, 0, ['name'], desc)
  assert.deepEqual(
    rows.map((g) => g.path[0]),
    ['D', 'Z', 'A', 'B', 'X', 'C'],
  )
  sortSiblings(rows, 0, ['name'], nextOrder(desc, 'ratio', 'shop'))
  assert.deepEqual(
    rows.map((g) => g.path[0]),
    ['B', 'Z', 'A', 'D', 'X', 'C'],
  )
})

test('dimension sort only changes the selected hierarchy level', () => {
  const rows = [group(null), group('item2'), group('item10')]
  const order = nextOrder(undefined, 'name')
  sortSiblings(rows, 0, ['brand', 'name'], order)
  assert.deepEqual(
    rows.map((g) => g.path[0]),
    [null, 'item2', 'item10'],
  )
  sortSiblings(rows, 0, ['name', 'brand'], order)
  assert.deepEqual(
    rows.map((g) => g.path[0]),
    ['item10', 'item2', null],
  )
})
