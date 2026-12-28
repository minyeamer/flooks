import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { chromium, webkit, devices } from 'playwright-core'

const origin = 'http://127.0.0.1:5740'
const api = process.env.FIXTURES
assert.match(api || '', /^http:\/\/127\.0\.0\.1:\d+$/)
const output =
  '../docs/draft/phase30/' + (process.env.CAPTURE === 'before' ? 'before' : 'after')
await mkdir(output, { recursive: true })
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const report = {
  commit: git('rev-parse', 'HEAD'),
  dirty: !!git('status', '--porcelain'),
  origin,
  started: new Date(),
  runs: [],
  failures: [],
}
const boards = ['sales_summary', 'sales_comparison', 'inventory']
const widths = [1440, 1024, 769, 768, 500, 390, 360, 320]
const large = 987654321012345
const label = '전체온라인매장및오프라인지점의일별결제금액과판매실적분석'
const fail = (msg) => {
  if (!report.failures.includes(msg)) report.failures.push(msg)
}
async function fixture(path, body) {
  const res = await fetch(api + '/api/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Origin: api, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  if (!res.ok) throw Error(path + ' ' + res.status + ' ' + (await res.text()))
  return { json: await res.json(), headers: { etag: res.headers.get('etag') || '"test"' } }
}
function results({ charts, dateRange }) {
  const rows = Array.from({ length: 12 }, (_, i) => ({
    _depth: 1,
    item_name: '상품 ' + (i + 1),
    lot_name: 'L' + i,
    expiry: dateRange.end,
    first_expiry: dateRange.end,
    quantity: 100 + i,
    expired: i,
    order_date: dateRange.end,
    shop: '온라인몰',
    payment_amount: 1900000,
    sku_quantity: 100,
    profit: 670000,
    orders: 75,
  }))
  return Object.fromEntries(
    charts.map((id) => [
      id,
      {
        value:
          {
            payment_amount: large,
            roi: 1.25,
            orders: 150,
            units: 2400,
            expired_units: 37,
            compare_sku_quantity: 190,
          }[id] ?? 5678901,
        previous: 5432100,
        rows,
      },
    ]),
  )
}
async function run(engine, name, profile, theme) {
  const browser = await engine.launch(
    engine === chromium
      ? { channel: 'chrome', headless: profile.hasTouch || process.env.HEADED !== '1' }
      : {},
  )
  try {
    const p = await browser.newPage({ ...profile, locale: 'ko-KR', colorScheme: theme })
    p.setDefaultTimeout(6500)
    const run = {
      name,
      theme,
      version: browser.version(),
      screens: [],
      queries: [],
      writes: [],
      checks: 0,
    }
    report.runs.push(run)
    let editing = false,
      edge = false
    p.on('pageerror', (e) => fail(name + ' ' + e.message))
    await p.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        path = url.pathname.split('/api/v1/')[1]
      const send = (json) => route.fulfill({ json })
      if (path === 'auth/session')
        return send({
          enabled: true,
          user: { email: 'mobile@example.test', role: editing ? 'editor' : 'viewer' },
          level: editing ? 2 : 1,
        })
      if (path === 'notifications') return send({ items: [], next: '', unread: 0 })
      if (path === 'auth/tokens' || path === 'values') return send([])
      if (path === 'query') {
        const q = request.postDataJSON()
        run.queries.push(q.charts)
        const data = results(q)
        if (edge) {
          if (data.profit) data.profit = { error: 'Query failed. ' + 'LongMessage'.repeat(8) }
          if (data.orders) data.orders = { value: null }
        }
        return send(data)
      }
      if (path === 'batch') {
        run.writes.push(path)
        if (editing) return route.fulfill(await fixture('batch', request.postDataJSON()))
      }
      if (request.method() === 'GET' && /^(charts|datasets|dashboards)(\/\w+)?$/.test(path)) {
        const response = await fixture(path + url.search)
        if (url.searchParams.get('view') === 'render') {
          response.json.editor = editing
          if (edge) {
            response.json.dashboard.title = label
            const layout = response.json.dashboard.mobileLayout
            layout.sections = layout.sections.filter((s) => s.title !== '광고비')
          }
        }
        if (path === 'dashboards') response.json.sales_summary.title = label
        return route.fulfill(response)
      }
      fail('Unexpected API ' + request.method() + ' ' + path)
      return route.abort()
    })
    const click = (selector) => {
      const target = p.locator(selector).first()
      return profile.hasTouch ? target.tap() : target.click()
    }
    const ready = (selector) => p.locator(selector).first().waitFor()
    const settle = () =>
      p.evaluate(async () => {
        await document.fonts.ready
        await new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
        )
      })
    async function size(width, height, id) {
      await p.setViewportSize({ width, height })
      await settle()
      const state = await p.evaluate(() => {
        const root = document.documentElement
        const bad = [
          ...document.querySelectorAll(
            '.navToggle,.quickActions button,.profile summary,.bell,.rowTools button,.mobileGrid .periodButton,.phoneTableTools button,.phoneSheet button,.mobileFilter,.mobileGrid .picker button,.mobileGrid .csvMore',
          ),
        ].flatMap((el) => {
          const r = el.getBoundingClientRect()
          if (!r.width || Math.min(r.width, r.height) >= 44) return []
          return [
            (el.className || el.tagName) +
              ':' +
              Math.round(r.width) +
              'x' +
              Math.round(r.height),
          ]
        })
        const clipped = [
          ...document.querySelectorAll('.mobileGrid [data-card=true] div[title]'),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.title)
        return {
          width: root.clientWidth,
          overflow: root.scrollWidth - root.clientWidth,
          mobile: !!document.querySelector('.mobileGrid'),
          theme: root.dataset.theme,
          bad,
          clipped,
        }
      })
      run.checks++
      if (
        state.width !== width ||
        state.overflow ||
        state.theme !== theme ||
        (id && state.mobile !== (width <= 768 || (!!profile.hasTouch && width <= 1024)))
      )
        fail(JSON.stringify({ name, id, width, state }))
      if (width <= 1024) for (const x of state.bad) fail('Small target ' + x)
      for (const x of state.clipped) fail('Clipped card ' + x)
    }
    async function capture(id) {
      const file = name + '-' + theme + '-' + id + '.png'
      await p.screenshot({ path: output + '/' + file, animations: 'disabled', fullPage: true })
      run.screens.push(file)
    }
    async function sweep(id) {
      const nav = await p.evaluate(() => performance.timeOrigin)
      if (!profile.hasTouch) {
        for (const w of [...widths, ...widths.slice(0, -1).reverse()]) await size(w, 850, id)
        await size(390, 844, id)
      } else {
        await size(390, 844, id)
        await p.waitForTimeout(300)
        const count = run.queries.length
        await size(844, 390, id)
        await size(390, 844, id)
        await p.waitForTimeout(200)
        if (run.queries.length !== count) fail(name + ' duplicate rotation ' + id)
      }
      assert.equal(await p.evaluate(() => performance.timeOrigin), nav)
    }
    await p.goto(origin)
    await ready('.cards .resource')
    run.asset = await p.locator('script[src]').first().getAttribute('src')
    await sweep()
    await capture('home')
    await click('.bell')
    await ready('.inbox[open]')
    await p.keyboard.press('Escape')
    for (const tab of ['chart', 'dataset', 'account', 'dashboard']) {
      if (tab === 'dashboard') await click('.accountBody a[href="/"]')
      else {
        await click('.navToggle')
        await click('.navigationSheet a[href="?home=' + tab + '"]')
      }
      await ready(tab === 'account' ? '.accountBody' : '.resource')
      await size(320, 780)
    }
    for (const id of boards) {
      await click('.resource a[href="?dashboard=' + id + '"]')
      await ready('article [data-panel]')
      await ready('[data-card=true] div[title]')
      await sweep(id)
      await capture(id)
      if (id === 'sales_summary') {
        if (name === 'chrome') {
          await size(1440, 900, id)
          await click('[data-chart="roi"] .csvMore')
          await ready('.metricDetails')
          await capture('metric-desktop')
          await click('.metricTop button:first-of-type')
          await ready('.csvOptions')
          await p.keyboard.press('Escape')
          await p.getByRole('button', { name: '조회 정보', exact: true }).click()
          await click('dialog[aria-label="조회 정보"] button:has-text("지표 설명")')
          await ready('.metricDetails')
          await p.keyboard.press('Escape')
          await ready('dialog[aria-label="조회 정보"][open]')
          await p.keyboard.press('Escape')
          await size(390, 844, id)
        }
        const roi = '[data-chart="roi"] .csvMore'
        await ready(roi)
        await p.locator(roi).first().scrollIntoViewIfNeeded()
        await settle()
        const queryCount = run.queries.length
        const originalURL = p.url()
        await click(roi)
        const sheet = p.locator('dialog.metricDetails')
        await sheet.getByText('광고비 합계', { exact: true }).waitFor()
        assert.match(await sheet.innerText(), /비교 기간/)
        assert.match(await sheet.locator('a').getAttribute('href'), /id=sales&metric=roi/)
        assert.equal(await sheet.evaluate(el => el.scrollWidth - el.clientWidth), 0)
        await capture('metric-details')
        await click('.metricTop [aria-label="닫기"]')
        await sheet.waitFor({ state: 'detached' })
        await settle()
        assert.equal(run.queries.length, queryCount)
        assert.equal(p.url(), originalURL)
        await click('.quickActions button[aria-expanded]:not([aria-controls])')
        await ready('.phoneSheet[open]')
        await size(320, 760, id)
        await p.keyboard.press('Escape')
      }
      await click('.navToggle')
      await click('.navigationSheet a[href="?home=dashboard"]')
      await ready('.cards .resource')
    }
    const boundary = run.queries.length
    edge = true
    await p.goto(origin + '/?dashboard=sales_summary')
    await ready('.mobileGrid .error')
    await p.getByText('데이터 없음', { exact: true }).first().waitFor()
    await size(320, 760, 'sales_summary')
    await capture('edge')
    assert.deepEqual(run.writes, [])
    assert(!run.queries.slice(boundary).flat().includes('ad_cost'))
    if (name === 'chrome' && theme === 'light') {
      edge = false
      editing = true
      const path = 'dashboards/sales_summary?view=edit'
      const before = (await fixture(path)).json.document
      await p.goto(origin + '/?dashboard=sales_summary')
      await click('[aria-controls=reportTools]')
      await p.getByRole('button', { name: '편집', exact: true }).click()
      await ready('.mobileInspector')
      const title = p.getByLabel('섹션 제목').first()
      await title.fill('모바일 핵심 지표')
      await Promise.all([
        p.waitForNavigation(),
        p.getByRole('button', { name: '저장', exact: true }).click(),
      ])
      await p.getByText('모바일 핵심 지표', { exact: true }).waitFor()
      await p.reload()
      await p.getByText('모바일 핵심 지표', { exact: true }).waitFor()
      const after = (await fixture(path)).json.document
      assert.deepEqual(run.writes, ['batch'])
      assert.notDeepEqual(before.dashboard.mobileLayout, after.dashboard.mobileLayout)
      delete before.dashboard.mobileLayout
      delete after.dashboard.mobileLayout
      assert.deepEqual(before.dashboard, after.dashboard)
      assert.deepEqual(before.charts, after.charts)
      run.persisted = true
    }
    if (run.queries.flat().includes('ad_cost') && profile.hasTouch)
      fail('Collapsed chart queried')
    console.log(name, theme, run.checks, report.failures.slice(0, 5))
  } finally {
    await browser.close()
  }
}
try {
  for (const theme of ['light', 'dark']) {
    await run(chromium, 'chrome', {}, theme)
    await run(chromium, 'android', devices['Pixel 7'], theme)
    await run(webkit, 'ios', devices['iPhone 13'], theme)
  }
  assert.deepEqual(report.failures, [])
} finally {
  await writeFile(output + '/manifest.json', JSON.stringify(report, null, 2))
}
