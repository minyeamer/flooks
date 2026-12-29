import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { chromium, webkit } from 'playwright-core'

const source = '../examples/config/datasets/sales'
const dataset = JSON.parse(await readFile(source + '.json', 'utf8'))
const sqlText = await readFile(source + '.sql', 'utf8')
const output = '../docs/draft/ui'
await mkdir(output, { recursive: true })

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {})
  try {
    const page = await browser.newPage({ colorScheme: engine === chromium ? 'dark' : 'light' })
    page.setDefaultTimeout(5000)
    const fixtures = {
      'auth/session': { enabled: false },
      charts: {},
      dashboards: {},
      datasets: { sales: dataset },
      'datasets/sales': { dataset, sqlText },
    }
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname.split('/api/v1/')[1]
      assert.ok(Object.hasOwn(fixtures, path), path)
      return route.fulfill({
        json: fixtures[path],
        headers: { etag: '"test"', 'X-Flooks-Editor': '1', 'X-Flooks-Dataset-Write': '1' },
      })
    })
    await page.goto('http://127.0.0.1:5740/?home=dataset&id=sales')
    await page.getByRole('button', { name: 'SQL 및 필드 편집' }).click()
    const dialog = page.locator('dialog.manage.studio')
    await dialog.locator('.sqlBox textarea').waitFor()
    for (const width of [1904, 1024, 801, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 917 })
      const layout = await dialog.evaluate((el) => {
        const rect = (s) => el.querySelector(s).getBoundingClientRect()
        return {
          overflow: el.scrollWidth - el.clientWidth,
          below: rect('fieldset').top >= rect('.shelfHead').bottom,
          sqlWidth: rect('.sqlBox').width,
          fieldsWidth: rect('.dsScroll').width,
          bodyWidth: rect('fieldset').width,
        }
      })
      console.log(engine.name(), width, layout)
      if ([1904, 390].includes(width))
        await page.screenshot({ path: output + '/sql-' + engine.name() + '-' + width + '.png' })
      assert.ok(layout.below)
      assert.equal(layout.overflow, 0)
      assert.ok(layout.sqlWidth >= layout.bodyWidth * 0.45)
      assert.ok(layout.fieldsWidth >= layout.bodyWidth - 1)
    }
    await dialog.locator('.sqlBox textarea').fill('SELECT 1')
    await dialog.getByLabel('표시 이름').first().fill('수정한 필드')
    await dialog.getByRole('button', { name: '스키마' }).click()
    await dialog.getByRole('button', { name: /^필드/ }).click()
    assert.equal(await dialog.getByLabel('표시 이름').first().inputValue(), '수정한 필드')
  } finally {
    await browser.close()
  }
}
