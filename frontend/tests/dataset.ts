import assert from 'node:assert/strict'
import test from 'node:test'
import { fromSource, importFields, serialize } from '../src/home/datasetModel.ts'

test('preserve user labels and import scalar dimensions', () => {
  const fields = importFields(
    [{ id: 'code', label: '코드', type: 'number' }],
    [
      { name: 'code', type: 'INTEGER' },
      { name: 'flag', type: 'BOOLEAN' },
      { name: 'at', type: 'DATETIME' },
      { name: 'ts', type: 'TIMESTAMP' },
      { name: 'times', type: 'TIME', repeated: true },
    ],
  )
  assert.deepEqual(
    fields.map((f) => f.type),
    ['number', 'boolean', 'datetime', 'timestamp'],
  )
  fields.push({ id: 'total', label: '합계', type: 'metric', expression: 'SUM(amount)' })
  const data = serialize(fields, [['batch', '0']])
  assert.equal(data.dimensions.code.label, '코드')
  assert.equal(data.parameters?.batch, 0)
  assert.deepEqual(
    fromSource({ ...data, id: 'a', name: 'A', dateField: 'day' }).map((f) => f.id),
    fields.map((f) => f.id),
  )
  assert.throws(() => serialize(fields, [['batch', '2.5']]))
  assert.throws(() =>
    serialize(fields, [
      ['n', '1'],
      ['N', '2'],
    ]),
  )
  assert.throws(() => serialize([...fields, fields[0]], []))
})
