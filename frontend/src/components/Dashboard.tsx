import { useState, useEffect } from 'react'
import { pickerSelection, resolvedChart } from '../utils/chart'
import { place } from '../utils/place'
import type { Config, Selection, Result } from '../types'
import { api } from '../api'
import { initialRange } from '../utils/date'
import Chart from './Chart'
import Filter from './Filter'
import Editor from '../editor/Editor'
import type { Session } from '../editor/model'

function initial({ dashboard: d }: Config): Selection {
  const p = new URLSearchParams(location.search)
  return {
    ...pickerSelection(
      d.datePicker,
      initialRange(p, d.timezone),
      p.has('_batch') ? Number(p.get('_batch')) : undefined,
    ),
    filters: Object.fromEntries(
      d.filters.map((f) => [
        f.id,
        p.has(f.id) ? p.getAll(f.id).filter(Boolean) : f.default || [],
      ]),
    ),
  }
}
export default function Dashboard({ config }: { config: Config }) {
  const { dashboard: d, charts, datasets } = config
  const [sel, set] = useState(() => initial(config)),
    [data, show] = useState<Record<string, Result>>({}),
    [width, resize] = useState(innerWidth),
    [fit, toggle] = useState(true),
    [refresh, reload] = useState(0)
  const [batch, choose] = useState(sel.batch)
  const [range, edit] = useState(sel.dateRange)
  useEffect(() => {
    const fn = () => resize(innerWidth)
    addEventListener('resize', fn)
    return () => removeEventListener('resize', fn)
  }, [])
  useEffect(() => {
    const p = new URLSearchParams({ dashboard: d.id, ...sel.dateRange })
    if (sel.batch !== undefined) p.set('_batch', String(sel.batch))
    for (const [k, v] of Object.entries(sel.filters))
      if (v.length || d.filters.find((f) => f.id === k)?.default?.length)
        for (const s of v.length ? v : ['']) p.append(k, s)
    history.replaceState(null, '', '?' + p)
    const abort = new AbortController()
    show({})
    const ids = Object.keys(charts)
    const groups = [
      ids.filter((k) => charts[k].type === 'scorecard'),
      ids.filter((k) => charts[k].type !== 'scorecard'),
    ]
    for (const list of groups)
      if (list.length)
        api<Record<string, Result>>(
          'query',
          { dashboard: d.id, charts: list, ...sel, refresh: refresh > 0 },
          abort.signal,
        )
          .then((v) => {
            if (!abort.signal.aborted) show((old) => ({ ...old, ...v }))
          })
          .catch((e) => {
            if (!abort.signal.aborted)
              show((old) => ({
                ...old,
                ...Object.fromEntries(list.map((k) => [k, { error: e.message }])),
              }))
          })
    return () => abort.abort()
  }, [sel, refresh])
  function change(id: string, v: string[]) {
    const filters = { ...sel.filters, [id]: v }
    const scope = d.filters.find((f) => f.id === id)?.scope
    if (scope)
      for (const f of d.filters.slice(d.filters.findIndex((f) => f.id === id) + 1))
        if (f.scope) filters[f.id] = []
    reload(0)
    set({ ...sel, filters })
  }
  const [session, open] = useState<Session>()
  const [message, report] = useState('')
  async function start() {
    report('편집 설정을 불러오는 중…')
    try {
      open(await api<Session>('dashboards/' + d.id + '?view=edit'))
      report('')
    } catch (e) {
      report(String(e))
    }
  }
  if (session)
    return (
      <Editor session={session} selection={sel} data={data} close={() => open(undefined)} />
    )
  const scale = fit ? Math.max(0.68, Math.min(1, (width - 36) / d.canvas.width)) : 1
  const invalid =
    !range.start ||
    !range.end ||
    range.start > range.end ||
    Date.parse(range.end) - Date.parse(range.start) >= 90 * 86400000
  return (
    <>
      <header>
        <a href="/" aria-label="홈" style={{ textDecoration: 'none' }}>
          <b>
            <i>F</i> flooks
          </b>
        </a>
        <span>{d.title}</span>
        <nav>
          {config.editor && <button onClick={start}>편집</button>}
          <button onClick={() => toggle(!fit)}>{fit ? '원본 크기' : '너비 맞춤'}</button>
          <button onClick={() => location.assign('?dashboard=' + d.id)}>초기화</button>
          <button className="primary" onClick={() => reload((x) => x + 1)}>
            ↻ 새로고침
          </button>
        </nav>
      </header>
      {message && <div className="notice">{message}</div>}
      {config.warning && (
        <div className="notice">마지막 정상 설정을 표시합니다 · {config.warning}</div>
      )}
      <main style={{ width: d.canvas.width * scale, height: d.canvas.height * scale }}>
        <article style={{ ...d.canvas, transform: 'scale(' + scale + ')' }}>
          {!d.panels.length && !d.texts?.length && !d.filters.length && (
            <div style={{ top: '40%', width: '100%', textAlign: 'center', color: '#697189' }}>
              <h2>빈 대시보드</h2>
              {config.editor && (
                <button className="primary" onClick={start}>
                  첫 차트 배치하기
                </button>
              )}
            </div>
          )}
          {d.texts?.map((t, i) => (
            <strong key={i} style={{ ...place(t), fontSize: t.size, color: t.color }}>
              {t.text}
            </strong>
          ))}
          <form
            className="picker"
            style={place(d.datePicker)}
            onSubmit={(e) => {
              e.preventDefault()
              if (!invalid) {
                reload(0)
                set({
                  ...pickerSelection(d.datePicker, range, batch),
                  filters: Object.fromEntries(
                    d.filters.map((f) => [
                      f.id,
                      f.field === datasets[f.dataset].dateField ? [] : sel.filters[f.id],
                    ]),
                  ),
                })
              }
            }}
          >
            <input
              type="date"
              required
              aria-label="시작일"
              value={range.start}
              onChange={(e) =>
                edit(
                  pickerSelection(d.datePicker, { ...range, start: e.target.value }).dateRange,
                )
              }
            />
            {!d.datePicker.single && (
              <>
                –
                <input
                  type="date"
                  required
                  aria-label="종료일"
                  value={range.end}
                  onChange={(e) => edit({ ...range, end: e.target.value })}
                />
              </>
            )}
            {!!d.datePicker.options?.length && (
              <select
                aria-label="조회 배치"
                style={{ minWidth: 0, maxWidth: 150, font: 'inherit' }}
                value={batch}
                onChange={(e) => choose(Number(e.target.value))}
              >
                {d.datePicker.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}
            <button disabled={invalid}>적용</button>
            {invalid && <small>1~90일을 선택하세요</small>}
          </form>
          {d.filters.map((f) => (
            <Filter
              key={f.id}
              {...{ f, sel, change }}
              dashboard={d.id}
              label={datasets[f.dataset].dimensions[f.field].label}
            />
          ))}
          {d.panels.map((p, i) => {
            const c = resolvedChart(charts[p.chart], d.presets)
            return (
              <section key={i} data-chart={c.id} style={place(p)}>
                <Chart key={c.id} c={c} d={datasets[c.dataset]} result={data[c.id]} />
              </section>
            )
          })}
        </article>
      </main>
    </>
  )
}
