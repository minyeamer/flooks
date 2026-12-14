import test from 'node:test'
import assert from 'node:assert/strict'
import {
  changes,
  element,
  update,
  suggestions,
  snippet,
  languages,
} from '../src/editor/developer.ts'

test('element changes are isolated and cannot redirect references', () => {
  const item = { kind: 'panels', key: 'a', box: { chart: 'a', x: 1 } }
  const draft = { items: [item], charts: { a: { id: 'a', type: 'scorecard' } } }
  const before = element(item, draft)
  const next = update(JSON.stringify({ ...before, box: { ...item.box, x: 0 } }), item, draft)
  assert.deepEqual(changes(before, element(next.items[0], next)), ['/box/x\n− 1\n+ 0'])
  assert.equal(item.box.x, 1)
  for (const text of [
    '{',
    '{}',
    '{"box":{"chart":"b"}}',
    '{"box":{"chart":"a"},"chart":{"id":"b"}}',
  ])
    assert.throws(() => update(text, item, draft))
})
test('schema, enums and dataset names are available for completion', () => {
  assert.deepEqual(
    suggestions({ chart: { properties: { type: { enum: ['bar'] } } } }, 'panels', {
      demo: { dimensions: { region: {} }, metrics: { amount: {} } },
    }),
    ['type', 'bar', 'demo', 'amount', 'region'],
  )
})
test('requests mask values and preserve chart structure', () => {
  const body = {
    id: 'a',
    filters: [{ value: ['private'] }],
    default: ['private'],
    title: 'private',
    options: [{ label: 'private', value: 12345 }],
    sqlText: 'private',
    token: 'private',
    style: { valueSize: 20 },
  }
  for (const lang of languages) {
    const code = snippet('http://localhost', 'charts', body, lang)
    assert.doesNotMatch(code, /private|12345/)
    assert.match(code, /hidden/)
    if (lang === 'JSON') assert.equal(JSON.parse(code).style.valueSize, 20)
  }
})
