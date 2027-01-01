import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { chromium, webkit, devices } from 'playwright-core'

const origin = 'http://127.0.0.1:' + (process.env.FLOOKS_TEST_PORT || '5740')
const api = process.env.FIXTURES
assert.match(api || '', /^http:\/\/127\.0\.0\.1:\d+$/)
const output =
  process.env.CAPTURE === 'ui'
    ? '../docs/draft/ui'
    : process.env.CAPTURE === 'editor'
      ? '../docs/draft/mobile-editor'
      : '../docs/draft/phase30/' + (process.env.CAPTURE === 'before' ? 'before' : 'after')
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
    let thread, scheduled, graph
    let brokenDraft = false, denyCheck = false
    const reportRequests = []
    let reportEditing = false
    let reportGrant
    const drills = []
    const posts = []
    const previews = []
    const delayed = Promise.withResolvers()
    const release = Promise.withResolvers()
    let catalogEditor = false,
      savedNotes,
      editing = false,
      edge = false
    p.on('pageerror', (e) => fail(name + ' ' + e.message))
    await p.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        path = url.pathname.split('/api/v1/')[1]
      const send = (json) => route.fulfill({ json })
      if (reportEditing && path === 'access') {
        if (request.method() === 'POST') reportGrant = request.postDataJSON()
        const owner = { direct: 4, level: 4, limits: { grant: 3, remove: 3 } }
        return send({
          'report/sales': { ...owner, members: { 'group/sales': 1 } },
          'group/sales': owner, 'dashboard/sales_summary': owner,
          'dashboard/sales_comparison': owner, 'dashboard/inventory': owner,
        })
      }
      if (reportEditing && path === 'batch') return route.fulfill(await fixture(path, request.postDataJSON()))
      if (path === 'reports' || path.startsWith('reports/')) return route.fulfill(await fixture(path + url.search))
      if (url.searchParams.get('view') === 'render') reportRequests.push(path)
      if (path === 'auth/session')
        return send({
          enabled: true,
          user: { email: 'mobile@example.test', role: editing ? 'editor' : 'viewer' },
          level: editing ? 2 : 1,
        })
      if (path === 'notifications' && url.searchParams.has('discussion')) {
        const { action, note } = request.postDataJSON() || {}
        if (action === 'comment') {
          const { chart, tag, start, end } = note
          thread = { id: '1', chart, tag, start, end, manage: true, resolved: false }
        }
        if (action === 'reply' || action === 'comment') {
          posts.push({ ...note, author: 'mobile@example.test', created: new Date() })
          thread.count = posts.length
        }
        if (action === 'resolve') thread.resolved = true
        const focus = action ? thread.id : url.searchParams.get('thread')
        return send({ threads: thread && url.searchParams.get('discussion') === 'sales_summary' ? [thread] : [],
          focus: focus || undefined, posts: focus ? posts : undefined })
      }
      if (path === 'notifications' && url.searchParams.has('schedules')) {
        if (request.method() === 'POST') scheduled = request.postDataJSON().schedule
        return send({ options: { payment_amount: ['shop'] }, schedule: scheduled,
          next: scheduled && '2026-12-31T00:00:00Z' })
      }
      if (path === 'notifications') return send({
        items: scheduled ? [{ id: '99', kind: 'briefing', scope: 'dashboard/sales_summary',
          title: '가상 매출', createdAt: '2026-12-30T00:00:00Z',
          briefing: { day: '2026-12-29', label: '결제금액', value: 12000, previous: 11000,
            group: '쇼핑몰', changes: [{ label: '온라인몰', delta: 1000 }], filters: scheduled.filters },
        }] : thread ? [{ id:'100', kind:'resolve', thread:thread.id, scope:'dashboard/sales_summary',
          title:'가상 매출', createdAt:'2026-12-30T01:00:00Z' }] : [], next: '', unread: 0,
      })
      if (path === 'auth/tokens' || path === 'values') return send([])
      if (path === 'drill') {
        const q = request.postDataJSON()
        if (!q.breakdown) {
          assert.deepEqual(q.charts, ['payment_by_shop'])
          assert.deepEqual(q.optionalMetrics, ['roi'])
          const [date, shop] = q.path
          assert.equal(date.field, 'order_date')
          if (shop) assert.deepEqual(shop, { field: 'shop', value: '서울점' })
          assert.equal(q.group, shop ? 'product' : 'shop')
          drills.push(q)
          return send({ rows: [{
            [q.group]: shop ? '상품 A' : '서울점', payment_amount: 345000,
            profit: 12000, orders: 3, roi: 0.55,
          }], more: false })
        }
        assert.equal(q.breakdown, true)
        assert.deepEqual(q.charts, ['compare_shop'])
        assert.equal(q.group, 'order_date')
        if (q.path.length) assert.equal(q.path[0].field, 'shop')
        const rows = [{ order_date: q.dateRange.start, payment_amount: 33000, _depth: 1 }]
        if (!q.path.length) rows.push({ _depth: 0, payment_amount: 33000 })
        return send({ rows, more: false })
      }
      if (path === 'validate') {
        const { preview, operations } = request.postDataJSON()
        if (!preview && denyCheck)
          return route.fulfill({status:403,json:{error:'비공개 보고서 제목'}})
        if (!preview) return route.fulfill(await fixture('validate', request.postDataJSON()))
        assert.deepEqual(preview.charts, ['compare_daily'])
        const chart = operations.find(op => op.id === 'compare_daily').data
        previews.push(chart)
        if (chart.timeRange?.days === 30) {
          delayed.resolve()
          await release.promise
          return send({ compare_daily: { error: 'stale result' } })
        }
        return send({ compare_daily: { rows: [
          { order_date: preview.dateRange.end, payment_amount: 345678, _depth: 1 },
          { payment_amount: 345678, _depth: 0 },
        ] } })
      }
      if (path === 'exports') return send({ allowed: true })
      if (path === 'query') {
        const q = request.postDataJSON()
        reportRequests.push(q.dashboard)
        run.queries.push(q.charts)
        const data = results(q)
        if (q.dashboard === 'inventory')
          for (const r of Object.values(data)) {
            const prior = new Date(Date.parse(q.dateRange.start) - 86400000)
              .toISOString()
              .slice(0, 10)
            r.quality = {
              status: 'delayed',
              reportDate: prior,
              collectedAt: prior + 'T08:00:00+09:00',
              deadline: q.dateRange.start + 'T09:30:00+09:00',
            }
            r.receivedAt = q.dateRange.start + 'T10:00:00+09:00'
          }
        const shops = ['서울점', '부산점', '광주점', '인천점', '대전점', '제주점']
        const dates = Array.from({ length: 12 }, (_, i) => '2026-12-' + (10 + i))
        if (data.compare_daily)
          data.compare_daily.rows = shops.flatMap((shop, j) =>
            dates.map((order_date, i) => ({
              shop,
              order_date,
              payment_amount: 120000 * (j + 1) + 45000 * Math.sin(i + j),
            })),
          )
        if (graph && data.compare_daily)
          data.compare_daily.rows = dates.map((order_date,i) => ({
            order_date, payment_amount: 125000 + 35000 * Math.sin(i), roi: i / 10,
          }))
        if (data.compare_shop)
          data.compare_shop.rows = [
            { shop: '서울점', payment_amount: 35000, _depth: 1 },
            { shop: q.dateRange.start + ' 행사', payment_amount: -2000, _depth: 1 },
            { _depth: 0, payment_amount: 33000 },
          ]
        if (data.payment_by_shop)
          data.payment_by_shop.rows = shops.flatMap((shop, j) =>
            [null, ...dates].map((order_date, i) => ({
              shop,
              order_date,
              _depth: i ? 1 : 0,
              payment_amount: 12000 * (i + j),
              profit: i * 300,
              roi: i ? i * 0.01 : 0.35,
              orders: i + j,
            })),
          )
        if (edge) {
          if (data.profit) data.profit = { error: 'Query failed. ' + 'LongMessage'.repeat(8) }
          if (data.orders) data.orders = { value: null }
        }
        return send(data)
      }
      if (path === 'batch') {
        if (catalogEditor && request.postDataJSON().operations[0].action !== 'restore') {
          savedNotes = request.postDataJSON()
          return send({})
        }
        run.writes.push(path)
        if (editing) return route.fulfill(await fixture('batch', request.postDataJSON()))
      }
      if (request.method() === 'GET' && /^(charts|datasets|dashboards)(\/\w+)?$/.test(path)) {
        const response = await fixture(path + url.search)
        if (brokenDraft && url.searchParams.get('view') === 'edit')
          response.json.document.charts.compare_daily.y = 'deleted_metric'
        if (url.searchParams.get('view') === 'render') {
          response.json.editor = editing
          const charts = response.json.charts
          if (charts.compare_daily)
            Object.assign(charts.compare_daily, {
              series: 'shop', timeRange: { days: 0 }, legend: { position: 'right' },
              targetLine: { enabled: true, value: 500000, color: '#bd317a' },
            })
          response.json.dashboard.dimensionColors = { shop: { 제주점: '#008899' } }
          if (graph && charts.compare_daily)
            Object.assign(charts.compare_daily, {
              type: 'bar', graph, x: 'order_date', series: '',
              metrics: graph === 'donut' ? ['payment_amount'] : ['payment_amount', 'roi'],
              legend: { position: 'bottom' },
            })
          if (charts.payment_by_shop)
            response.json.datasets[charts.payment_by_shop.dataset].dimensions.product = { label: '상품', type: 'string' }
          if (charts.payment_by_shop)
            Object.assign(charts.payment_by_shop, {
              type: 'pivot',
              rows: ['order_date', 'shop'],
              columns: ['shop'],
              drillPath: ['order_date', 'shop', 'product'],
              tableOptions: { optionalMetrics: ['roi'] },
            })
          if (edge) {
            response.json.dashboard.title = label
            const layout = response.json.dashboard.mobileLayout
            layout.sections = layout.sections.filter((s) => s.title !== '광고비')
          }
        }
        if (reportEditing) {
          response.headers['X-Flooks-Editor'] = 'enabled'
          response.headers['X-Flooks-Sharing'] = 'enabled'
        }
        if (catalogEditor) {
          response.headers['X-Flooks-Editor'] = 'enabled'
          response.headers['X-Flooks-Dataset-Write'] = 'enabled'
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
    async function checkedSave(history = false) {
      const writes = run.writes.length
      await p.getByRole('button', { name: '저장', exact: true }).click()
      const dialog = p.locator('dialog.preflight')
      await dialog.getByText('서버 검사 통과').waitFor()
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true)
      assert.equal(run.writes.length, writes)
      const submit = dialog.getByRole('button', { name: '변경 사항 저장' })
      const confirm = dialog.getByRole('checkbox')
      if (await confirm.count()) {
        assert.ok(await submit.isDisabled())
        await confirm.check()
      }
      if (history) {
        await dialog.getByText('대시보드 이력').click()
        const versions = p.locator('dialog.versions')
        await versions.getByText('복원 미리보기', {exact:true}).click()
        await versions.getByText('복원 후', {exact:true}).waitFor()
        assert.equal(await versions.getByText('새 버전으로 복원').count(), 0)
        await p.keyboard.press('Escape')
        await versions.waitFor({ state:'detached' })
      }
      assert.ok(await submit.evaluate(el => el.getBoundingClientRect().bottom <= el.closest('dialog').getBoundingClientRect().bottom))
      await capture('preflight', false)
      await Promise.all([p.waitForNavigation(), submit.click()])
    }
    async function capture(id, fullPage = true) {
      const file = name + '-' + theme + '-' + id + '.png'
      await p.screenshot({ path: output + '/' + file, animations: 'disabled', fullPage })
      run.screens.push(file)
    }
    async function sweep(id) {
      const doc = await p.evaluateHandle(() => document)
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
      assert.ok(await doc.evaluate((original) => original === document))
      await doc.dispose()
    }
    // Verify report routes using the actual filtered navigation endpoint.
    const initialSize = p.viewportSize()
    await p.setViewportSize({ width: profile.hasTouch ? 360 : 1100, height: 800 })
    await p.goto(origin + '/?report=sales&dashboard=inventory')
    await ready('.notice:has-text("열 수 없습니다")')
    assert.deepEqual(reportRequests, [])
    await p.goto(origin + '/?report=sales&start=2026-12-12&end=2026-12-18&shop=온라인몰')
    await ready('main article')
    await settle()
    assert.equal(new URL(p.url()).searchParams.get('dashboard'), 'sales_summary')
    const active = '.reportContents a[aria-current="page"]'
    const menu = '.navToggle[aria-label="리포트 탐색"]'
    if (profile.hasTouch) {
      await size(360, 800, 'sales_summary')
      await click(menu)
      await ready('dialog.navigationSheet[open]')
      assert.ok((await p.locator(active).boundingBox()).height >= 44)
    } else {
      await size(1100, 800, 'sales_summary')
      const before = await p.locator('main').boundingBox()
      assert.ok(before.x >= 240 && before.x + before.width <= 1100)
      await click('.reportToggle')
      await p.locator('#reportSidebar').waitFor({ state: 'hidden' })
      assert.ok((await p.locator('main').boundingBox()).width > before.width)
      await click('.reportToggle')
    }
    assert.match(await p.locator(active).getAttribute('href'), /sales_summary/)
    await capture('report-navigation', false)
    assert.ok(reportRequests.includes('sales_summary'))
    assert.ok(reportRequests.every(x => x === 'sales_summary' || x === 'dashboards/sales_summary'))
    await Promise.all([p.waitForNavigation(), click('.reportContents a[href*="sales_comparison"]')])
    await ready('main article')
    await settle()
    assert.match(await p.locator(active).getAttribute('href'), /sales_comparison/)
    assert.equal(new URL(p.url()).searchParams.get('report'), 'sales')
    const linked = new URL(p.url()).searchParams
    assert.equal(linked.get('start'), '2026-12-12')
    assert.equal(linked.get('end'), '2026-12-18')
    assert.equal(linked.get('comparison_shop'), '온라인몰')
    assert.equal(linked.has('shop'), false)
    await p.reload()
    await ready('main article')
    assert.equal(new URL(p.url()).searchParams.get('comparison_shop'), '온라인몰')
    assert.match(await p.locator(active).getAttribute('href'), /sales_comparison/)
    await p.goBack()
    await ready('main article')
    assert.equal(new URL(p.url()).searchParams.get('shop'), '온라인몰')
    assert.match(await p.locator(active).getAttribute('href'), /sales_summary/)
    if (name === 'chrome' || name === 'android') {
      if (name === 'chrome') {
        await p.setViewportSize({ width: 1600, height: 900 })
        await p.getByRole('button', {name: '저장된 보기', exact:true}).click()
        await p.getByLabel('보기 이름').fill('개인 매출')
        await click('.analysisDialog form button.primary')
        await p.keyboard.press('Escape')
        await p.waitForURL('**/*view.local=*')
        await Promise.all([p.waitForNavigation(), click('.reportContents a[href*="sales_comparison"]')])
        await ready('main article')
        const privateLink = new URL(p.url()).searchParams
        assert.ok(privateLink.has('report.local'))
        assert.ok(!privateLink.has('comparison_shop') && !privateLink.has('start'))
        assert.match(await p.locator('.reportConditions').innerText(), /온라인몰/)
        await p.setViewportSize({ width: 1100, height: 800 })
      }
      reportEditing = true
      await p.goto(origin + '/?home=report')
      await click('[aria-label="자사 매출 관리"]')
      const editor = p.locator('.reportEditor')
      await editor.locator('fieldset:not([disabled])').waitFor()
      const condition = editor.locator('.reBinding').last()
      await condition.getByRole('textbox').fill('조회 기간')
      assert.ok(await editor.locator('.reActions .primary').isDisabled())
      await condition.getByRole('textbox').fill('쇼핑몰')
      assert.ok(await editor.locator('.reActions .primary').isEnabled())
      await editor.getByLabel('대시보드 검색').fill('inventory')
      await click('.reResults button')
      const recipient = editor.getByRole('checkbox')
      assert.equal(await recipient.isChecked(), false)
      await recipient.check()
      await capture('report-editor', false)
      assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth))
      await click('.reActions button:has-text("취소")')
      assert.deepEqual((await fixture('reports/sales')).json.dashboards, ['sales_summary', 'sales_comparison'])
      if (!profile.hasTouch) {
        const id = 'test_' + theme
        await click('.desktopActions .primary')
        await editor.getByLabel('리포트 이름').fill('주간 실적')
        await editor.getByLabel('리포트 ID').fill(id)
        await click('.reResults button:has-text("sales_summary")')
        await editor.getByLabel('표시 이름').fill('요약 보기')
        await editor.getByLabel('섹션').fill('실적')
        await click('.reResults button:has-text("sales_comparison")')
        await editor.locator('.reLabel').last().press('Alt+ArrowUp')
        assert.match(await editor.locator('.reLabel').first().innerText(), /sales_comparison/)
        await editor.locator('.reLabel').first().dragTo(editor.locator('.reLabel').last())
        await click('.reBindings button:has-text("기간 연결")')
        await Promise.all([p.waitForNavigation(), click('.reActions .primary')])
        const saved = (await fixture('reports/' + id + '?view=navigation')).json
        assert.deepEqual(saved.dashboards.map(x => x.id), ['sales_summary','sales_comparison'])
        assert.equal(saved.dashboards[0].title, '요약 보기')
        assert.equal(saved.dashboards[0].section, '실적')
        assert.deepEqual(saved.bindings[0].targets, {sales_summary:'period', sales_comparison:'period'})
        await fixture('batch', { operations: [{resource:'report',action:'delete',id}] })
        await click('[aria-label="자사 매출 공유"]')
        await ready('.reportGrant label')
        assert.equal(await p.locator('.reportGrant input:checked').count(), 0)
        await click('.reportGrant label')
        await p.getByLabel('대상 사용자 또는 그룹').fill('someone@example.test')
        p.once('dialog', d => d.accept())
        await click('button.action:has-text("부여")')
        await ready('[role=status]:has-text("저장했습니다")')
        assert.deepEqual(reportGrant.dashboards, ['sales_summary'])
        assert.equal(reportGrant.action, 'grant')
        await p.getByLabel('대상 사용자 또는 그룹').fill('group/sales')
        p.once('dialog', d => d.accept())
        await Promise.all([
          p.waitForResponse(r => r.url().endsWith('/api/v1/access') && r.request().method() === 'POST'),
          click('button.action:has-text("부여")'),
        ])
        assert.equal(reportGrant.action, 'shareDashboards')
        assert.equal(reportGrant.subject, 'group/sales')
      }
      reportEditing = false
    }
    await p.setViewportSize(initialSize)
    await p.goto(origin)
    await ready('.cards .resource')
    run.asset = await p.locator('script[src]').first().getAttribute('src')
    await sweep()
    await capture('home')
    await click('.profile summary')
    await click('.profile select.appearance')
    await ready('.choiceSearch input')
    await click('.profile select.appearance')
    await p.locator('.choiceMenu').waitFor({ state: 'detached' })
    await click('.profile select.appearance')
    await p.locator('.choiceSearch input').fill('시스템')
    await click('#choiceList [role=option]')
    await ready('.profile[open]')
    await click('.profile summary')
    await click('.bell')
    await ready('.inbox[open]')
    await p.keyboard.press('Escape')
    for (const tab of ['report', 'chart', 'dataset', 'account', 'dashboard']) {
      if (tab === 'dashboard') await click('.accountBody a[href="/"]')
      else {
        await click('.navToggle')
        await click('.navigationSheet a[href="?home=' + tab + '"]')
      }
      await ready(tab === 'account' ? '.accountBody' : '.resource')
      await size(320, 780)
      if (name === 'chrome') await capture(tab)
      if (tab === 'dataset') {
        await click('a[href="?home=dataset&id=sales"]')
        await ready('.datasetDocs')
        await p.getByLabel('필드 검색').fill('roi')
        assert.equal(await p.locator('.docField').count(), 1)
        await p
          .locator('.docField')
          .getByText('이익 합계를 광고비 합계로 나눈 비율입니다.')
          .waitFor()
        assert.equal(await p.getByRole('button', { name: '문서 편집' }).count(), 0)
        await capture('catalog')
        await click('.catalogDialog [aria-label=닫기]')
      }
    }
    for (const id of boards) {
      await click('.resource a[href="?dashboard=' + id + '"]')
      await ready('article [data-panel]')
      await ready('[data-card=true] div[title]')
      await sweep(id)
      await capture(id)
      if (id === 'sales_comparison') {
        const panel = '[data-chart=compare_shop] '
        if (name === 'chrome') {
          await size(1440, 900, id)
          await click(panel + 'tfoot .deltaLink')
          await ready(panel + '.bridgeScroll')
          await capture('contribution-desktop')
          await click(panel + 'button:has-text("기간 비교")')
          await size(390, 844, id)
        }
        await click(panel + 'tbody .deltaLink')
        await ready(panel + '.bridgeScroll')
        const table = p.locator(panel + '.bridgeScroll')
        assert.match(await table.innerText(), /신규/)
        assert.match(await table.innerText(), /이탈/)
        await capture('contribution')
        await click(panel + '.bridgeScroll tbody button')
        await p.locator('dialog.explore select').selectOption('order_date')
        await ready('dialog.explore tbody td')
        assert.match(await p.locator('dialog.explore tbody').innerText(), /33,000/)
        await p.keyboard.press('Escape')
        await p.getByLabel('기여도 분석 기준').selectOption('order_date')
        await ready(panel + '.bridgeScroll th:has-text("주문일자")')
        assert.match(await table.innerText(), /33,000/)
        await click(panel + 'button:has-text("기간 비교")')
      }
      if (id === 'inventory' && name === 'chrome') {
        await size(1440, 900, id)
        await p.getByRole('button', { name: '조회 정보', exact: true }).click()
        await click('.qualityWarning')
        await ready('.qualityInfo[data-status="delayed"]')
        const warning = await p.locator('.qualityWarning').innerText()
        const [, start, report] = warning.match(/요청일 (\S+) → 기준일 (\S+)/)
        assert.equal(Date.parse(start) - Date.parse(report), 86400000)
        assert.ok((await p.locator('.qualityInfo').innerText()).includes(report))
        await capture('freshness')
        await p.keyboard.press('Escape')
        await size(390, 844, id)
      }
      if (id === 'sales_summary') {
        if (name === 'chrome') {
          await size(1440, 900, id)
          await click('[data-chart="roi"] .csvMore')
          await ready('.metricDetails')
          await capture('metric-desktop', false)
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
        await ready('[data-chart=compare_daily] svg text')
        await size(360, 800, id)
        const chart43 = p.locator('[data-chart=compare_daily]').first()
        await chart43.locator('.goalKey').waitFor()
        await chart43.locator('svg [stroke="#bd317a" i]').first().waitFor({ state: 'attached' })
        await chart43.locator('svg [stroke="#008899" i]').first().waitFor({ state: 'attached' })
        await chart43.screenshot({ path: output + '/' + name + '-' + theme + '-goal.png' })
        await capture('trend')
        const badge = '[data-chart=compare_daily] .discussionBadge'
        await click(badge)
        await p.locator('.discussion [name=start]').fill('2026-12-12')
        await p.locator('.discussion [name=end]').fill('2026-12-16')
        await p.getByLabel('댓글', { exact: true }).fill('기획전 시작')
        await p.getByLabel('담당자 이메일').fill('sales@example.test')
        await click('.discussion .primary')
        await ready('.discussionPost')
        assert.equal(thread.chart, 'compare_daily')
        assert.equal(thread.start, '2026-12-12')
        assert.equal(thread.end, '2026-12-16')
        assert.equal(posts[0].mention, 'sales@example.test')
        await click('.discussion .analysisHead button')
        await ready(badge + '.marked')
        await capture('annotation')
        await click(badge)
        await p.getByLabel('답글', { exact: true }).fill('확인했습니다')
        await click('.discussion .primary')
        await p.locator('.discussionPost').nth(1).waitFor()
        assert.equal(await p.locator('dialog.discussion').evaluate(el => el.scrollWidth - el.clientWidth), 0)
        await capture('discussion')
        await click('.discussion button:has-text("해결")')
        await ready('.discussion button:has-text("다시 열기")')
        await click('.discussion .analysisHead button')
        assert.equal(run.queries.length, queryCount)
        const comparison = p.locator('.crossBar select').first()
        if (await comparison.count()) {
          assert.equal(
            await comparison.evaluate((el) => getComputedStyle(el).backgroundRepeat),
            'no-repeat',
          )
        }
        await p.getByText('쇼핑몰 상세', { exact: true }).first().click()
        const viewport = p.locator('.phoneTable .pivot').first()
        await viewport.waitFor()
        await viewport.scrollIntoViewIfNeeded()
        await settle()
        const corners = () =>
          viewport.evaluate((v) =>
            [
              ...v.querySelectorAll(
                'thead th:first-child,tbody tr:first-child td:first-child,tfoot td:first-child',
              ),
            ].map((c) => c.getBoundingClientRect().left),
          )
        const before = await corners()
        assert.equal(before.length, 4)
        await viewport.evaluate((v) => {
          v.scrollLeft = 275
          v.scrollTop = 90
        })
        await settle()
        assert(await viewport.evaluate((v) => v.scrollLeft > 100))
        assert.deepEqual(await corners(), before)
        assert(
          await viewport.evaluate((v) => {
            const corner = v.querySelector('tfoot td')
            const r = corner.getBoundingClientRect()
            return document.elementFromPoint(r.left + 10, r.top + 10) === corner
          }),
        )
        await viewport.screenshot({ path: output + '/' + name + '-' + theme + '-pivot.png' })
        const settings = p.locator('dialog.tableDialog')
        const openTable = p.locator('[data-chart=payment_by_shop] .tableExplore').first()
        const initialQueries = run.queries.length
        await openTable.click()
        await settings.getByLabel('ROI', { exact: true }).check()
        await settings.getByLabel('총계 위치').selectOption('top')
        await settings.getByLabel('주문일자 정렬 기준').selectOption('order_date')
        await settings.getByLabel('주문일자 정렬 방향').selectOption('asc')
        await settings.getByLabel('주문일자 표시 개수').fill('9')
        await capture('table-options', false)
        await settings.getByText('적용', { exact: true }).click()
        await viewport.evaluate((el) => {
          el.scrollTop = 90
          el.scrollLeft = 0
        })
        await settle()
        assert.equal(await viewport.locator('tbody tr').count(), 9)
        assert.match(await viewport.locator('tbody tr').first().innerText(), /2026-12-10/)
        assert.match(await viewport.locator('tfoot').innerText(), /35/)
        assert.ok(
          await viewport.evaluate((el) => {
            const total = el.querySelector('tfoot td').getBoundingClientRect()
            const head = el.querySelector('thead tr:last-child th').getBoundingClientRect()
            return Math.abs(total.top - head.bottom) < 2
          }),
        )
        assert.equal(initialQueries, run.queries.length)
        if (name === 'chrome' && theme === 'light') {
          await p.locator('[data-chart=payment_by_shop] .csvInline').first().click()
          await click('.metricTop button:first-of-type')
          await p.getByLabel('전체 합계 포함').check()
          await p.getByLabel('표시 형식 유지').uncheck()
          const [file] = await Promise.all([
            p.waitForEvent('download'),
            p.locator('.csvOptions button.primary').click(),
          ])
          const lines = (await readFile(await file.path(), 'utf8')).trim().split(/\r?\n/)
          assert.equal(lines.length, 11)
          assert.match(lines[0], /ROI/)
          assert.match(lines[1], /총 합계.*0.35/)
          assert.match(lines[2], /2026-12-10/)
        }
        const beforeDrill = p.url()
        await click('[aria-controls=reportTools]')
        await p.getByRole('button', { name: '클릭 동작 · 교차 필터', exact: true }).click()
        const modal = p.locator('dialog.explore')
        await viewport.locator('tbody .exploreValue').first().click()
        const city = modal.locator('tbody .exploreValue').first()
        await city.waitFor()
        await city.click()
        await modal.getByText('상품 A', { exact: true }).waitFor()
        assert.match(await modal.locator('tbody').innerText(), /55/)
        assert.equal(await modal.evaluate(el => el.scrollWidth <= el.clientWidth), true)
        await capture('drill-path', false)
        if (name === 'chrome' && theme === 'light') {
          await modal.locator('.csvInline').click()
          const [download] = await Promise.all([
            p.waitForEvent('download'), p.locator('.csvOptions button.primary').click(),
          ])
          const csv = await readFile(await download.path(), 'utf8')
          assert.match(csv, /주문일자.*쇼핑몰.*상품.*ROI/)
          assert.match(csv, /서울점.*상품 A.*0.55/)
        }
        await p.goBack()
        await city.waitFor()
        await city.click()
        await modal.getByText('상품 A', { exact: true }).waitFor()
        await modal.locator('.explorePath button').nth(1).click()
        await city.waitFor()
        await p.goBack()
        await modal.waitFor({ state: 'detached' })
        assert.equal(p.url(), beforeDrill)
        assert.equal(drills.length, 5)
        for (const query of drills) {
          assert.deepEqual(query.filters, drills[0].filters)
          assert.deepEqual(query.dateRange, drills[0].dateRange)
          assert.deepEqual(query.cross, drills[0].cross)
        }
        await p.getByRole('button', { name: '교차 필터로 전환', exact: true }).click()
        assert.equal(initialQueries, run.queries.length)
        await openTable.click()
        await settings.getByText('기본값 복원').click()
        assert.doesNotMatch(await viewport.locator('thead').innerText(), /ROI/)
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
    if (run.queries.flat().includes('ad_cost') && profile.hasTouch)
      fail('Collapsed chart queried')
    if ((name === 'chrome' && theme === 'light') || (name === 'ios' && theme === 'dark')) {
      edge = false
      editing = true
      const path = 'dashboards/sales_summary?view=edit'
      const before = (await fixture(path)).json.document
      await p.goto(origin + '/?dashboard=sales_summary')
      await p.setViewportSize({ width: 390, height: 844 })
      await ready('[data-panel] div[title]')
      await click('[aria-controls=reportTools]')
      await p.getByRole('button', { name: '편집', exact: true }).click()
      await ready('.canvasStudio[data-free=true]')
      await p.getByRole('button', { name: '행 배치', exact: true }).click()
      await ready('.mobileInspector')
      const title = p.getByLabel('섹션 제목').first()
      await title.fill('모바일 핵심 지표')
      const target = p.locator('section[data-card=true] .selectChart').nth(2)
      if (profile.hasTouch) await target.tap()
      else await target.click()
      const settings = p.locator('.mobileSettings')
      const input = (label) => settings.getByLabel(label, { exact: true })
      const nameText = '모바일 주문 ' + name
      await input('차트 제목').fill(nameText)
      const corner = p.locator('.mobileCorner')
      if (!profile.hasTouch) {
        await corner.scrollIntoViewIfNeeded()
        const box = await corner.boundingBox()
        await p.mouse.move(box.x + 25, box.y + 25)
        await p.mouse.down()
        await p.mouse.move(box.x + 47, box.y + 52, { steps: 4 })
        await p.mouse.up()
        assert.equal(await input('높이 (px)').inputValue(), '131')
        assert(+(await input('너비 (%)').inputValue()) > 50)
      }
      for (const [field, value] of [
        ['너비 (%)', '55'],
        ['높이 (px)', '134'],
        ['숫자 크기', '18'],
      ]) {
        await input(field).fill(value)
        await input(field).blur()
      }
      await input('배경색').fill('#245068')
      await input('글자색').fill('#ffffff')
      await settle()
      assert.equal(await target.evaluate((el) => getComputedStyle(el).opacity), '0')
      await settings.evaluate((el) => (el.closest('.inspector').scrollTop = 0))
      await corner.scrollIntoViewIfNeeded()
      await capture('editor')
      await checkedSave()
      await p.getByText('모바일 핵심 지표', { exact: true }).waitFor()
      await p.reload()
      await p.getByText('모바일 핵심 지표', { exact: true }).waitFor()
      const card = p.getByText(nameText, { exact: true })
      await card.waitFor()
      const appearance = await card.evaluate((el) => {
        const section = el.closest('section')
        const style = getComputedStyle(el.parentElement)
        return [
          section.offsetHeight,
          style.backgroundColor,
          style.color,
          getComputedStyle(el.nextElementSibling).fontSize,
          section.offsetWidth > section.parentElement.nextElementSibling.offsetWidth,
        ]
      })
      assert.deepEqual(appearance, [
        134,
        'rgb(36, 80, 104)',
        'rgb(255, 255, 255)',
        '18px',
        true,
      ])
      const after = (await fixture(path)).json.document
      assert.deepEqual(run.writes, ['batch'])
      assert.notDeepEqual(before.dashboard.mobileLayout, after.dashboard.mobileLayout)
      delete before.dashboard.mobileLayout
      delete after.dashboard.mobileLayout
      assert.deepEqual(before.dashboard, after.dashboard)
      assert.deepEqual(before.charts, after.charts)
      run.persisted = true
      if (name === 'chrome') {
        brokenDraft = true
        await p.setViewportSize({width:1440,height:900})
        const button = name => p.getByRole('button', {name, exact:true})
        await button('편집').click()
        await button('게시 전 검사').click()
        const review = p.locator('dialog.preflight')
        assert.ok(await button('변경 사항 저장').isDisabled())
        await review.locator('.finding').filter({hasText:'deleted_metric'}).press('Enter')
        await p.locator('.object.panels[data-active=true][aria-label="일별 결제금액"]').waitFor()
        await p.locator('.inspector [data-slot=metrics] .fieldChip select').first().selectOption('payment_amount')
        await p.locator('.workspace').focus()
        denyCheck = true
        await p.keyboard.press('Control+s')
        await review.getByText('변경 권한이 없는 항목이 있습니다.').waitFor()
        assert.doesNotMatch(await review.innerText(), /비공개 보고서 제목/)
        assert.ok(await button('변경 사항 저장').isDisabled())
        denyCheck = false
        await button('다시 검사').click()
        await review.getByText('서버 검사 통과').waitFor()
        await review.getByText(/공유 차트 변경/).first().waitFor()
        assert.ok(await button('변경 사항 저장').isDisabled())
        await review.getByRole('checkbox').check()
        assert.ok(await button('변경 사항 저장').isEnabled())
        await capture('preflight-shared',false)
        await p.keyboard.press('Escape')
        await review.waitFor({state:'detached'})
        p.once('dialog', d => d.accept())
        await button('취소').click()
        brokenDraft = false
        assert.deepEqual(run.writes,['batch'])
      }
    }
    if (name === 'ios' && theme === 'dark') {
      await p.setViewportSize({ width: 1500, height: 900 })
      await ready('.reportHeader')
      const before = (await fixture('dashboards/sales_summary?view=edit')).json.document
      const button = (name) => p.getByRole('button', { name, exact: true })
      await button('편집').click()
      await click('.editorHome i')
      await ready('.cards .resource')
      await click('.resource a[href="?dashboard=sales_summary"]')
      await ready('.reportHeader')
      await button('편집').click()
      await p.locator('.object.panels[aria-label="일별 결제금액"]').click()
      const daily = p.locator('.object.panels[data-active=true]')
      await button('데이터').click()
      const inspector = p.locator('.inspector')
      const gallery = p.locator('dialog.galleryDialog')
      const changeType = button('차트 유형 변경')
      const convert = async () => {
        await changeType.click()
        await gallery.getByRole('button', {name:'표', exact:true}).click()
        await gallery.getByLabel(/공유 범위/).selectOption('all')
        await button('변경 적용').click()
      }
      await changeType.click()
      assert.equal(await gallery.locator('.galleryGrid button').count(), 5)
      await gallery.getByRole('button', {name:'피벗 표'}).click()
      assert.equal(await gallery.getByLabel('열 1').inputValue(), '')
      assert.ok(await button('변경 적용').isDisabled())
      await gallery.getByLabel('열 1').selectOption('shop')
      await capture('gallery', false)
      assert.ok(await button('변경 적용').isEnabled())
      await gallery.getByRole('button', {name:'취소'}).click()
      assert.ok(await button('↶ 실행 취소').isDisabled())
      const findSetting = inspector.getByLabel('설정 검색')
      await findSetting.fill('목표선')
      await findSetting.press('Enter')
      await inspector.getByLabel('목표선 표시').check()
      await inspector.getByLabel('목표값').fill('320000')
      await inspector.getByLabel('목표값').blur()
      await daily.locator('.goalKey').waitFor()
      await button('스타일 복사').click()
      await button('↶ 실행 취소').click()
      await button('↶ 실행 취소').click()
      assert.equal(await daily.locator('.goalKey').count(), 0)
      await button('스타일 붙여넣기').click()
      assert.match(await daily.locator('.goalKey').innerText(), /320,000/)
      await button('↶ 실행 취소').click()
      await button('데이터').click()
      await convert()
      await daily.locator('table').first().waitFor()
      assert.equal(previews.length, 0)
      await button('↶ 실행 취소').click()
      assert.match(await changeType.innerText(), /선 그래프/)
      await convert()
      const fields = inspector.locator('.fieldEditor')
      const metrics = fields.locator('[data-slot=metrics] .fieldChip select')
      await fields.locator('summary').click()
      await fields.getByLabel('필드 검색').fill('sku_quantity')
      await fields.locator('.fieldResults button').click()
      await fields.getByText('측정항목에 추가', { exact: true }).click()
      assert.equal(await metrics.nth(1).inputValue(), 'sku_quantity')
      await fields.locator('[data-slot=metrics] [data-field=sku_quantity] button[aria-expanded]').click()
      await fields.getByText('위로', { exact: true }).press('Enter')
      assert.equal(await metrics.first().inputValue(), 'sku_quantity')
      await fields.locator('[data-slot=metrics] [data-field=sku_quantity] button').last().click()
      assert.equal(await metrics.count(), 1)
      await fields.locator('[data-slot=metrics] .fieldChip button').last().click()
      await fields.getByRole('status').filter({ hasText: '하나 이상' }).waitFor()
      assert.equal(await metrics.count(), 1)
      await button('↶ 실행 취소').click()
      assert.equal(await metrics.first().inputValue(), 'sku_quantity')
      await button('↶ 실행 취소').click()
      assert.equal(await metrics.nth(1).inputValue(), 'sku_quantity')
      await button('↶ 실행 취소').click()
      assert.equal(await metrics.count(), 1)
      assert.equal(previews.length, 0)
      await fields.locator('summary').click()
      await inspector.getByLabel('합계 표시').check()
      await daily.getByRole('button', { name: '이 차트 조회' }).click()
      await daily.getByText('345,678').first().waitFor()
      assert.deepEqual(previews[0].rows, ['order_date'])
      await inspector.getByLabel('자동 미리보기').check()
      const days = inspector.getByLabel('최근 일수')
      await days.fill('7')
      await days.fill('14')
      await daily.getByText('345,678').first().waitFor()
      assert.equal(previews.length, 2)
      assert.equal(previews[1].timeRange.days, 14)
      await inspector.getByLabel('제목', { exact: true }).fill('미리보기 테스트')
      await p.waitForTimeout(750)
      assert.equal(previews.length, 2)
      await days.fill('30')
      await daily.getByText('조회 중…', { exact: true }).waitFor()
      await delayed.promise
      await inspector.getByLabel('자동 미리보기').uncheck()
      await button('↶ 실행 취소').click()
      release.resolve()
      await settle()
      assert.equal(previews[2].timeRange.days, 30)
      assert.equal(await days.inputValue(), '14')
      assert.equal(await daily.locator('.previewNotice').count(), 0)
      await daily.getByText('345,678').first().waitFor()
      for (let n = 0; n < 5; n++) await button('↶ 실행 취소').click()
      assert.match(await changeType.innerText(), /선 그래프/)
      await button('모바일').click()
      await ready('.canvasStudio[data-free=true]')
      const goalPanel = p.locator('.object.panels[aria-label="일별 결제금액"]')
      await goalPanel.click()
      await button('스타일').click()
      await button('스타일 붙여넣기').click()
      await goalPanel.locator('.goalKey').waitFor()
      await inspector.getByLabel('범례 위치').selectOption('bottom')
      assert.match(await inspector.locator('.scopeTag').innerText(), /모바일 전용/)
      await p.setViewportSize({ width: 360, height: 780 })
      await settle()
      assert.equal(await p.locator('.canvasStudio .layers').count(), 0)
      assert.equal(await goalPanel.locator('.goalKey i').count(), 0)
      await goalPanel.screenshot({ path: output + '/mobile-style-preview.png' })
      await p.setViewportSize({ width: 1440, height: 900 })
      await settle()
      const order = p.locator('.object.panels').nth(2)
      await order.click()
      await button('배치').click()
      const x = p.locator('.geometry').getByLabel('X', { exact: true })
      const left = Number(await x.inputValue())
      await p.keyboard.press('ArrowRight')
      assert.equal(Number(await x.inputValue()), left + 1)
      await p.keyboard.press('Control+z')
      assert.equal(Number(await x.inputValue()), left)
      await p.keyboard.press('Control+Shift+z')
      assert.equal(Number(await x.inputValue()), left + 1)
      const pos = await order.boundingBox()
      await p.mouse.move(pos.x + 20, pos.y + 20)
      await p.mouse.down()
      await p.mouse.move(pos.x + 20, pos.y + 40, { steps: 3 })
      await p.mouse.up()
      assert((await order.boundingBox()).y > pos.y + 10)
      await button('데이터').click()
      const dataset = p
        .locator('.inspector')
        .getByRole('combobox', { name: '데이터셋', exact: true })
      await dataset.click()
      const search = p.locator('.choiceSearch input')
      await p.locator('.choiceMenu').screenshot({ path: output + '/datasets.png' })
      await search.fill('ZZZZ')
      await ready('.choiceMenu [role=status]')
      await dataset.click()
      await search.waitFor({ state: 'detached' })
      assert.ok(await dataset.evaluate((el) => el === document.activeElement))
      await dataset.click()
      assert.equal(await search.inputValue(), '')
      await search.fill('sales')
      await ready('#choiceList [role=option]')
      await p.locator('.choiceMenu').screenshot({ path: output + '/search.png' })
      await search.press('Escape')
      await p.locator('.inspector').getByRole('combobox', { name: '지표', exact: true }).click()
      await search.fill('payment_amount')
      await search.press('Enter')
      assert.equal(
        await p
          .locator('.inspector')
          .getByRole('combobox', { name: '지표', exact: true })
          .inputValue(),
        'payment_amount',
      )
      await p.locator('.workspace').focus()
      await p.keyboard.press('Control+z')
      await p.locator('.inspector').getByLabel('제목', { exact: true }).fill('자유 배치 주문')
      await button('스타일').click()
      await p.locator('.inspector').getByLabel('숫자 크기', { exact: true }).fill('21')
      await p.locator('.inspector').getByLabel('숫자 크기', { exact: true }).blur()
      await capture('free')
      await button('데스크톱').click()
      assert.equal(await p.getByText('자유 배치 주문', { exact: true }).count(), 0)
      await button('모바일').click()
      await checkedSave()
      await p.setViewportSize({ width: 360, height: 780 })
      await ready('.freeSheet')
      const title = p.getByText('자유 배치 주문', { exact: true })
      await title.waitFor()
      assert.equal(
        await title.evaluate((el) => getComputedStyle(el.nextElementSibling).fontSize),
        '21px',
      )
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360)
      const after = (await fixture('dashboards/sales_summary?view=edit')).json.document
      assert.equal(after.dashboard.mobileLayout.canvas.width, 390)
      const goalFormat = after.dashboard.mobileLayout.sections
        .flatMap((s) => s.rows.flat())
        .find((c) => c.format?.targetLine)?.format
      assert.equal(goalFormat?.targetLine.value, 320000)
      assert.equal(goalFormat?.legend.position, 'bottom')
      await p.locator('.freeSheet .goalKey').filter({ hasText: '320,000' }).first().waitFor()
      await p.locator('.freeSheet [data-chart=compare_daily]').first().screenshot({
        path: output + '/mobile-style-saved.png',
      })
      delete before.dashboard.mobileLayout
      delete after.dashboard.mobileLayout
      assert.deepEqual(after.dashboard, before.dashboard)
      assert.deepEqual(after.charts, before.charts)
      await capture('free-view')
      await click('[aria-controls=reportTools]')
      await button('편집').tap()
      await ready('.canvasStudio[data-free=true]')
      await order.tap()
      await button('스타일').tap()
      const font = p.locator('.inspector').getByLabel('숫자 크기', { exact: true })
      assert.equal(await font.inputValue(), '21')
      await font.fill('23')
      await font.blur()
      assert.equal(await font.inputValue(), '23')
      await button('다중 선택').tap()
      await p.locator('.object.panels').first().tap()
      assert.equal(await p.locator('.object[data-active=true]').count(), 2)
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360)
      await capture('free-touch')
      await button('다중 선택').tap()
      await button('＋ 차트 추가').tap()
      assert.equal(await gallery.locator('.galleryGrid button').count(), 5)
      assert.ok(await gallery.evaluate(el => el.scrollWidth <= el.clientWidth))
      await capture('gallery-mobile', false)
      await gallery.getByRole('button', {name:'취소'}).tap()
      await p.setViewportSize({ width: 1500, height: 900 })
      await button('데스크톱').click()
      await p.locator('.object.panels[aria-label="일별 결제금액"]').click()
      await button('데이터').click()
      await changeType.click()
      await gallery.getByRole('button', {name:'피벗 표'}).click()
      assert.equal(await gallery.getByLabel(/공유 범위/).inputValue(), 'copy')
      await gallery.getByLabel('열 1').selectOption('shop')
      await button('변경 적용').click()
      await inspector.locator('.tableSettings').getByLabel('ROI', { exact: true }).check()
      await inspector.getByLabel('주문일자 표시 개수').fill('10')
      await inspector.getByLabel('상세 분석 단계 추가').selectOption('shop')
      await checkedSave(true)
      const saved = (await fixture('dashboards/sales_summary?view=edit')).json.document
      const fork = saved.dashboard.panels.find(panel => panel.mobileId === 'compare_daily').chart
      assert.notEqual(fork, 'compare_daily')
      assert.equal(saved.charts[fork].type, 'pivot')
      assert.deepEqual(saved.charts[fork].tableOptions.optionalMetrics, ['roi'])
      assert.equal(saved.charts[fork].tableOptions.levels.order_date.limit, 10)
      assert.deepEqual(saved.charts[fork].columns, ['shop'])
      assert.deepEqual(saved.charts[fork].drillPath, ['order_date','shop'])
      const other = (await fixture('dashboards/sales_comparison?view=edit')).json.document
      assert.deepEqual(other.charts.compare_daily, before.charts.compare_daily)
    }
    if (name === 'chrome') {
      const button = (name) => p.getByRole('button', { name, exact: true })
      if (theme === 'light') {
        edge = false
        await p.setViewportSize({ width: 360, height: 800 })
        for (graph of ['combo','horizontalPercent','trend','donut']) {
          await p.goto(origin + '/?dashboard=sales_summary')
          const plot = p.locator('[data-chart=compare_daily]').first()
          await plot.scrollIntoViewIfNeeded()
          await plot.locator('svg text').first().waitFor()
          await settle()
          if (graph === 'combo') {
            const labels = await plot.locator('svg text').allTextContents()
            assert.ok(labels.some(t => t.endsWith('원')), labels.join(','))
            assert.ok(labels.some(t => t.endsWith('%')), labels.join(','))
          }
          await capture('graph-' + graph, false)
        }
        graph = undefined
      }
      catalogEditor = true
      editing = true
      await p.setViewportSize({ width: 1440, height: 900 })
      await p.goto(origin + '/?home=chart')
      await button('＋ 새 차트').click()
      const newChart = p.locator('dialog.manage')
      await newChart.locator('.galleryGrid button').first().waitFor()
      assert.equal(await newChart.locator('.galleryGrid button').count(), 5)
      await newChart.getByRole('button', { name: '선 그래프', exact: true }).click()
      await newChart.getByLabel('가로축 1').waitFor()
      await capture('home-chart-gallery', false)
      await newChart.locator('select').first().selectOption('sales')
      await newChart.getByRole('button', { name: '표', exact: true }).click()
      const fields = newChart.locator('.fieldEditor')
      await fields.locator('summary').click()
      await fields.getByLabel('필드 검색').fill('sku_quantity')
      await fields.evaluate(el => el.scrollIntoView({ block: 'center' }))
      await settle()
      const metrics = fields.locator('[data-slot=metrics] .fieldChip')
      async function dragField(handle, target, cancel = false) {
        const a = await handle.boundingBox()
        const b = await target.boundingBox()
        await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
        await p.mouse.down()
        await p.mouse.move(b.x + b.width / 2, b.y + b.height / 4, { steps: 12 })
        await fields.locator('[data-over=true]').waitFor()
        if (cancel) await p.keyboard.press('Escape')
        await p.mouse.up()
      }
      const grip = fields.locator('.fieldResults .fieldGrip')
      await dragField(grip, metrics.first(), true)
      assert.equal(await metrics.first().locator('select').inputValue(), '')
      await dragField(grip, metrics.first())
      assert.equal(await metrics.first().locator('select').inputValue(), 'sku_quantity')
      await capture('field-panel', false)
      await dragField(metrics.locator('.fieldGrip'), fields.locator('.fieldTrash'))
      assert.equal(await metrics.first().locator('select').inputValue(), '')
      await newChart.getByRole('button', {name:'복합 차트'}).click()
      await newChart.getByLabel('가로축 1').selectOption('order_date')
      await newChart.getByLabel('측정항목 1').selectOption('payment_amount')
      assert.ok(await button('만들기').isDisabled())
      await newChart.getByLabel('측정항목 추가').selectOption('roi')
      await newChart.getByLabel('이름', {exact:true}).fill('결제금액과 ROI')
      assert.ok(await button('만들기').isEnabled())
      await Promise.all([p.waitForResponse('**/api/v1/batch'), button('만들기').click()])
      const combo = savedNotes.operations[0].data
      assert.equal(combo.graph, 'combo')
      assert.deepEqual(combo.metrics, ['payment_amount', 'roi'])
      await p.goto(origin + '/?home=dataset&id=sales')
      await button('문서 편집').click()
      await click('.freshSettings summary')
      await p.getByLabel('원본 수집 시각 필드').selectOption('order_date')
      await p.getByLabel('허용 지연 (분)').fill('45')
      const id = 'model.example.sales'
      const node = {
        unique_id: id,
        description: '쇼핑몰 매출',
        columns: { shop: { description: '판매 채널', data_type: 'STRING' } },
        raw_code: 'private',
      }
      await p.getByLabel('dbt 문서 가져오기').setInputFiles({
        name: 'manifest.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ nodes: { [id]: node } })),
      })
      await p.getByLabel('dbt 모델').selectOption(id)
      await button('누락 필드 사용처 보기').click()
      const field = p.locator('.docField').filter({ hasText: 'payment_amount' }).first()
      await field.locator('.dbtUsage summary').click()
      await field.locator('a[href*="dashboard="]').first().waitFor()
      await capture('dbt-impact')
      await button('전체 필드 보기').click()
      await p.getByLabel('필드 검색').fill('shop')
      await p.locator('.docField').getByText('판매 채널').waitFor()
      await p.getByLabel('shop 출처', { exact: true }).fill('판매 시스템')
      await capture('catalog-edit')
      await Promise.all([p.waitForResponse('**/api/v1/batch'), button('문서 저장').click()])
      const notes = savedNotes.operations[0].data
      assert.equal(notes.freshness.field, 'order_date')
      assert.equal(notes.freshness.graceMinutes, 45)
      assert.equal(notes.dbtModel, id)
      assert.equal(notes.dimensions.shop.dbtDescription, '판매 채널')
      assert.equal(notes.dimensions.shop.dbtType, 'STRING')
      assert.equal(notes.dimensions.shop.origin, '판매 시스템')
      assert.match(notes.dimensions.shop.description, /짝수일/)
      assert.doesNotMatch(JSON.stringify(savedNotes), /private|expression|sales.sql/)

      const path = 'charts/payment_amount'
      const original = (await fixture(path)).json
      await fixture('batch', {
        operations: [
          { resource: 'chart', id: original.id, action: 'patch', data: { title: '이력 검증' } },
        ],
      })
      await p.setViewportSize({ width: theme === 'light' ? 1024 : 320, height: 850 })
      await p.goto(origin + '/?home=chart&id=' + original.id)
      await button('변경 이력').click()
      const history = p.locator('dialog.versions')
      await history.getByText('이력 검증', { exact: true }).waitFor()
      await button('복원 미리보기').click()
      await history.getByText('복원 후', { exact: true }).waitFor()
      assert.equal(await history.evaluate((el) => el.scrollWidth - el.clientWidth), 0)
      assert.ok(
        await history
          .locator('.versionActions')
          .evaluate((el) => el.scrollHeight <= el.clientHeight),
      )
      await capture('history')
      await Promise.all([
        p.waitForResponse('**/api/v1/batch'),
        button('새 버전으로 복원').click(),
      ])
      assert.deepEqual((await fixture(path)).json, original)

      await p.setViewportSize({ width: 1440, height: 900 })
      await p.goto(origin + '/?dashboard=sales_summary&shop=' + encodeURIComponent('온라인몰'))
      await button('저장된 보기').click()
      await click('.briefSettings summary')
      await p.getByLabel('일별 예산 (MiB)').fill('3072')
      await button('현재 조건으로 예약').click()
      await ready('.briefNext')
      assert.deepEqual(scheduled.filters.shop, ['온라인몰'])
      assert.equal(scheduled.dailyMiB, 3072)
      assert.deepEqual(scheduled.days, [1, 2, 3, 4, 5])
      await capture('brief-settings')
      await p.keyboard.press('Escape')
      await click('.bell')
      await ready('.briefBody')
      assert.match(await p.locator('.briefBody').innerText(), /온라인몰.*1,000/)
      await capture('brief-inbox', false)
      await click('.inboxTarget')
      await p.waitForURL('**/*start=2026-12-29*')
      assert.equal(new URL(p.url()).searchParams.get('shop'), '온라인몰')
      await button('저장된 보기').click()
      await click('.briefSettings summary')
      await button('예약 해제').click()
      await p.getByText('예약을 해제했습니다.').waitFor()
      assert.equal(scheduled, undefined)
      await p.keyboard.press('Escape')
      await click('.bell')
      await click('.inboxTarget:has-text("차트 대화 해결")')
      await ready('.discussionPost')
      await ready('.discussion button:has-text("다시 열기")')
      assert.equal(await p.locator('.discussionPost').count(), 2)
      await capture('discussion-desktop')
    }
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
