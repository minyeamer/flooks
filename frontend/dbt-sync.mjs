import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { readModels } from './src/home/catalog.ts'
import { fieldUsage, planSync } from './src/home/dbt.ts'

async function sync() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { apply: { type: 'boolean' }, dataset: { type: 'string' } },
  })
  if (positionals.length !== 1)
    throw Error('npm run dbt:sync -- <manifest.json> [--dataset ID] [--apply]')
  const raw = await readFile(positionals[0], 'utf8')
  const models = new Map(readModels(raw).map((m) => [m.id, m]))
  const token = process.env.FLOOKS_API_TOKEN
  const port = Number(process.env.FLOOKS_PORT || 5740)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid FLOOKS_PORT')
  let tag
  async function api(path, body) {
    const r = await fetch('http://127.0.0.1:' + port + '/api/v1/' + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'Content-Type': 'application/json', 'If-Match': tag } : {}),
      },
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!r.ok)
      throw Error(
        path +
          ' HTTP ' +
          r.status +
          ' · ' +
          (r.status === 409
            ? '변경 충돌이 발생했습니다. 다시 미리보기 하세요.'
            : '서비스와 접근 권한을 확인하세요.'),
      )
    if (!body) {
      const rev = r.headers.get('ETag')
      if (!rev || (tag && tag !== rev)) throw Error('목록 조회 중 설정이 변경되었습니다.')
      tag = rev
    }
    return r.json()
  }
  const datasets = await api('datasets')
  const charts = Object.values(await api('charts'))
  const dashboards = Object.values(await api('dashboards'))
  const operations = [],
    reports = []
  for (const [id, doc] of Object.entries(datasets)) {
    if (!doc.dbtModel || (values.dataset && id !== values.dataset)) continue
    const model = models.get(doc.dbtModel)
    const { blocked, fields, changes, patch } = planSync(doc, model)
    const usage = fieldUsage(id, charts, dashboards)
    reports.push({
      dataset: id,
      model: doc.dbtModel,
      generatedAt: model?.generatedAt,
      blocked,
      changes,
      fields: fields.map((f) => ({ ...f, usage: usage(f.id) })),
    })
    if (Object.keys(patch).length)
      operations.push({ resource: 'dataset', id, action: 'patch', data: patch })
  }
  if (!reports.length) throw Error('조회 가능한 dbt 연결 데이터셋이 없습니다.')
  const blocked = reports.some((r) => r.blocked.length)
  if (values.apply && !blocked && operations.length) await api('batch', { operations })
  console.log(
    JSON.stringify(
      {
        mode: values.apply ? 'apply' : 'preview',
        saved: values.apply && !blocked ? operations.length : 0,
        reports,
      },
      null,
      2,
    ),
  )
  if (values.apply && blocked) process.exitCode = 1
}
sync().catch((e) => {
  console.error(e instanceof SyntaxError ? '잘못된 JSON입니다.' : e.message)
  process.exitCode = 1
})
