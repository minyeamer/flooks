import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  heatWeight,
  copyStyle,
  cellStyle,
  rowRule,
  seriesColor,
  seriesPalette,
} from '../src/utils/chart.ts'
import { format } from '../src/utils/format.ts'
import { csvBlob } from '../src/utils/csv.ts'
import type { Definition, ColumnStyle } from '../src/types'

test('format units, fixed precision, grouping, signs and empty values', () => {
  assert.equal(
    format(-12340000, 'man', null, { parentheses: true, decimals: 1 }),
    '(1,234.0만)',
  )
  assert.equal(format(210000000, 'eok'), '2.1억')
  assert.equal(format(12345, 'currency_krw', null, { ungrouped: true }), '12345원')
  assert.equal(format(0.123, 'points'), '12.30%p')
  assert.equal(format(0, 'percent', null, { zero: '' }), '')
  assert.equal(format(null, 'number', null, { empty: '미정' }), '미정')
  assert.equal(format('2024-02-29', 'weekday'), '2024. 02. 29. (목)')
  assert.equal(format('2024-02-29', 'ym'), '2024-02')
  assert.equal(format('2025-02-29', 'weekday'), '2025-02-29')
})
test('first matching rule, whole row, empty and total opt-in', () => {
  const col: ColumnStyle = {
    background: '#dddddd',
    rules: [
      {
        operator: 'between',
        value: '0',
        upper: '2',
        color: '#111111',
        textColor: '#eeeeee',
        row: true,
      },
      { operator: 'gte', value: '0', color: '#222222', totals: true },
      { operator: 'empty', value: '', color: '#333333' },
    ],
  }
  const rule = rowRule({ columnStyles: { n: col } } as Definition, ['n'], { n: 2 })
  assert.equal(cellStyle(undefined, 'A', false, rule).color, '#eeeeee')
  assert.equal(cellStyle(col, 0).background, '#111111')
  assert.equal(cellStyle(col, 0, true).background, '#222222')
  assert.equal(cellStyle(col, null).background, '#333333')
  assert.equal(cellStyle(col).background, undefined)
  assert.equal(cellStyle(col, -1).background, '#dddddd')
})
test('style transfer preserves bindings and only copies compatible fields', () => {
  const source = {
    id: 's',
    type: 'table',
    dataset: 'a',
    rows: ['a'],
    metrics: ['sales'],
    columnStyles: { a: { wrap: true }, sales: { format: 'man' } },
  } as Definition
  const target = {
    id: 't',
    type: 'table',
    dataset: 'b',
    rows: ['b'],
    metrics: ['sales'],
    filters: [],
  } as unknown as Definition
  const result = copyStyle(source, target)
  assert.equal(result.dataset, 'b')
  assert.deepEqual(result.rows, ['b'])
  assert.deepEqual(result.columnStyles, { sales: { format: 'man' } })
  assert.equal(target.columnStyles, undefined)
  assert.equal(seriesColor(source, 'A'), seriesColor(target, 'A'))
  assert.equal(seriesColor({ ...source, seriesColors: { A: '#123456' } }, 'A'), '#123456')
})
test('CSV preserves raw date keys unless formatting is selected', async () => {
  const sheet = {
    headers: ['2024-02-29'],
    formattedHeaders: ['02/29'],
    count: 1,
    row: (_: number, f: boolean) => [f ? format(15000, 'man') : 15000],
  }
  assert.equal(
    await csvBlob(sheet, 0, 1, false, false, false).text(),
    '"2024-02-29"\r\n"15000"\r\n',
  )
  assert.equal(await csvBlob(sheet, 0, 1, true, false, false).text(), '"02/29"\r\n"1.5만"\r\n')
})
test('heatmap handles signed ranges and clamps outliers', () => {
  const style = { heatMin: -10, heatMax: 10 }
  assert.equal(heatWeight(0, 100, style), 0.5)
  assert.equal(heatWeight(-100, 100, style), 0)
  assert.equal(heatWeight(100, 100, style), 1)
  assert.equal(heatWeight(-30, 100), 0.3)
})

test('automatic series colors avoid collisions independent of rank and preserve explicit colors', () => {
  const chart = {} as Definition
  const names = ['A', 'M', 'Y']
  const colors = seriesPalette(chart, names)
  assert.equal(new Set(colors).size, names.length)
  assert.deepEqual(seriesPalette(chart, [...names].reverse()), [...colors].reverse())
  const custom = { ...chart, seriesColors: { A: '#123456', M: '#123456' } }
  assert.deepEqual(seriesPalette(custom, names).slice(0, 2), ['#123456', '#123456'])
})
