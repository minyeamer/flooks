import { test } from 'node:test'
import assert from 'node:assert/strict'
import { csvBlob, withinLimit } from '../src/utils/csv.ts'
test('Excel BOM, quoting, formula protection and signed numbers', async () => {
  const file = csvBlob(
    {
      headers: ['=1', '한글', '수량', '금액'],
      count: 1,
      row: () => [' \t+cmd()', 'a,"b"\nc', -10, '-1,000원'],
    },
    0,
    1,
    false,
    false,
    true,
  )
  assert.deepEqual([...new Uint8Array(await file.slice(0, 3).arrayBuffer())], [239, 187, 191])
  assert.equal(
    await file.text(),
    '"\'=1","한글","수량","금액"\r\n"\' \t+cmd()","a,""b""\nc","-10","-1,000원"\r\n',
  )
})
test('CSV page, formatted values and full total', async () => {
  const file = csvBlob(
    { headers: ['값'], count: 4, row: (i, f) => [f ? i + '원' : i], total: () => [6] },
    2,
    2,
    true,
    true,
    false,
  )
  assert.equal(new Uint8Array(await file.arrayBuffer())[0], 34)
  assert.equal(await file.text(), '"값"\r\n"2원"\r\n"3원"\r\n"6"\r\n')
})
test('large exports retain the last row and reject oversize results', async () => {
  const sheet = { headers: ['n'], count: 250000, row: (i: number) => [i] }
  assert.ok(
    (await csvBlob(sheet, 0, sheet.count, false, false, false).text()).endsWith('"249999"\r\n'),
  )
  assert.equal(withinLimit(250000, 9), false)
  assert.throws(() => csvBlob(sheet, 0, sheet.count, false, true, false))
})
