import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fieldUsage, planSync } from '../src/home/dbt.ts'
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

const now = Date.parse('2026-12-01T12:00:00Z')
const mapped = {
  ...dataset,
  dbtModel: model,
  dimensions: { day: { ...dataset.dimensions.day, dbtColumn: 'created', dbtType: 'DATE' } },
  metrics: {
    orders: { ...dataset.metrics.orders, dbtColumn: 'order_count', dbtDescription: '건수' },
  },
}
function manifest(
  at = now,
  columns: Record<string, object> = {
    created: { description: '생성일', data_type: 'timestamp' },
    day: { description: '무시' },
    orderCount: { description: '건수' },
    orders: { description: '주문' },
  },
) {
  return readModels(
    JSON.stringify({
      metadata: { generated_at: new Date(at).toISOString() },
      nodes: { [model]: { unique_id: model, description: '새 설명', columns } },
    }),
  )[0]
}
test('dbt sync prioritizes mappings, reports type drift and suggests names without rebinding', () => {
  const m = manifest()
  const { fields, changes, patch } = planSync(mapped, m, now)
  assert.deepEqual(patch.dimensions, {
    day: { dbtDescription: '생성일', dbtType: 'TIMESTAMP' },
  })
  assert.deepEqual(fields[1], {
    id: 'orders',
    column: 'order_count',
    status: 'missing',
    link: 'mapped',
    candidates: ['orderCount'],
  })
  assert.ok(
    changes.some(
      (c) => c.property === 'dbtType' && c.before === 'DATE' && c.after === 'TIMESTAMP',
    ),
  )
  assert.equal(patch.metrics, undefined)
  const updated = connect(mapped, m)
  assert.equal(updated.metrics.orders.dbtColumn, 'order_count')
  assert.equal(updated.metrics.orders.dbtDescription, '건수')
  assert.deepEqual(planSync(updated, m, now).patch, {})
  assert.doesNotMatch(JSON.stringify(patch), /COUNT|수동|조회일|무시/)
})
test('sync refuses old, undated, newer-than-clock, missing and empty models', () => {
  for (const m of [
    undefined,
    manifest(now - 86400001),
    manifest(now + 600000),
    manifest(now, {}),
    { ...manifest(), generatedAt: '' },
    { ...manifest(), id: model + '2' },
  ]) {
    const plan = planSync(mapped, m, now)
    assert.ok(plan.blocked.length)
    assert.deepEqual(plan.patch, {})
  }
  assert.ok(
    planSync(
      { ...mapped, dbtGeneratedAt: new Date(now).toISOString() },
      manifest(now - 1000),
      now,
    ).blocked.length,
  )
})
test('dbt impact distinguishes filter scope, shared charts, pivot, standalone charts and unused fields', () => {
  const usage = fieldUsage(
    'd',
    [
      { dataset: 'd', id: 'c', metric: 'revenue' },
      {
        dataset: 'd',
        id: 'p',
        rows: ['day'],
        columns: ['shop'],
        metrics: ['units'],
        sort: { field: 'rank', direction: 'asc' },
      },
      { dataset: 'other', id: 'z', metric: 'revenue' },
      { dataset: 'd', id: 'alone', y: 'revenue' },
    ],
    [
      {
        id: 'a',
        panels: [{ chart: 'c' }, { chart: 'p' }],
        filters: [{ dataset: 'other', field: 'brand', scope: ['p'] }],
      },
      { id: 'b', panels: [{ chart: 'c' }, { chart: 'z' }] },
    ],
  )
  assert.deepEqual(usage('revenue'), [
    { chart: 'c', dashboards: ['a', 'b'] },
    { chart: 'alone', dashboards: [] },
  ])
  for (const id of ['day', 'shop', 'units', 'rank', 'brand'])
    assert.deepEqual(usage(id), [{ chart: 'p', dashboards: ['a'] }])
  assert.deepEqual(usage('unused'), [])
})
