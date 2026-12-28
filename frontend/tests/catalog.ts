import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connect, notesPatch, readModels } from '../src/home/catalog.ts'
import { fromSource, serialize } from '../src/home/datasetModel.ts'

const model = 'model.example.orders'
const dataset = {
  id: 'sales',
  name: '매출',
  dateField: 'day',
  description: '수동 설명',
  dimensions: { day: { label: '날짜', type: 'date', description: '조회일' } },
  metrics: { orders: { label: '주문', expression: 'COUNT(*)', origin: '주문 테이블' } },
}

test('import only selected dbt notes, preserve manual notes and exclude SQL', () => {
  const [node] = readModels(
    JSON.stringify({
      nodes: {
        [model]: {
          unique_id: model,
          description: '모델 설명',
          raw_code: 'private',
          depends_on: { nodes: ['source.example.orders', 'test.example.check'] },
          columns: { day: { description: '주문일' }, unused: { description: 'private' } },
        },
      },
    }),
  )
  const doc = connect(dataset, node)
  assert.equal(doc.description, '수동 설명')
  assert.equal(doc.dimensions.day.description, '조회일')
  assert.equal(doc.dimensions.day.dbtDescription, '주문일')
  assert.deepEqual(doc.dbtParents, ['source.example.orders'])
  assert.doesNotMatch(JSON.stringify(notesPatch(doc)), /private|COUNT|expression/)
  assert.equal(connect(doc).dimensions.day.dbtDescription, undefined)
  assert.equal(connect(doc).dimensions.day.description, '조회일')
  assert.throws(() => readModels('{}'))
})
test('field metadata survives SQL editor round trips', () => {
  const metrics = {
    orders: { ...dataset.metrics.orders, dbtColumn: 'order_id', dbtDescription: '주문번호' },
  }
  const saved = serialize(fromSource({ ...dataset, metrics }), [])
  assert.equal(saved.metrics.orders.dbtColumn, 'order_id')
  assert.equal(saved.metrics.orders.dbtDescription, '주문번호')
  assert.equal(saved.dimensions.day.description, '조회일')
})

test('metric notes survive editing, import and metadata-only patch', () => {
  const notes = {
    unit: '%',
    aggregation: '비율',
    numerator: '이익',
    denominator: '광고비',
    aggregationNote: '합계 기준',
  }
  const input = { ...dataset, metrics: { orders: { ...dataset.metrics.orders, ...notes } } }
  const saved = serialize(fromSource(input), [])
  const updated = connect(
    { ...input, ...saved },
    readModels(
      JSON.stringify({
        nodes: { [model]: { unique_id: model, columns: { orders: { description: '건수' } } } },
      }),
    )[0],
  )
  const patch = notesPatch(updated) as any
  for (const [k, v] of Object.entries(notes)) assert.equal(patch.metrics.orders[k], v)
  assert.equal(patch.metrics.orders.dbtDescription, '건수')
  assert.equal('unit' in patch.dimensions.day, false)
  assert.equal('expression' in patch.metrics.orders, false)
})
