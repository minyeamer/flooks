import { useState, useEffect, memo, useMemo } from 'react'
import { pickerSelection, resolvedChart } from '../utils/chart'
import { place } from '../utils/place'
import type { Config, Selection, Result, Definition } from '../types'
import { api } from '../api'
import ComparisonBar from './ComparisonBar'
import {
  initialRange,
  initialComparison,
  compareRange,
  comparisons,
  type Comparison,
} from '../utils/date'
import Chart from './Chart'
import Trend, { TrendContext } from './Trend'
import Explore, { ExploreContext } from './Explore'
import { applySelection, type PickValue } from '../utils/explore'
import Filter from './Filter'
import { CrossContext } from './Cross'
import { accepts, toggleCross, type Cross } from '../utils/cross'
import { useOptions } from './useOptions'
import Editor from '../editor/Editor'
import type { Session } from '../editor/model'

import { batches, loadBatches } from '../utils/queue'

const Panel = memo(Chart)
const empty: Cross[] = []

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
  const panels = useMemo(
    () => d.panels.map((p) => resolvedChart(charts[p.chart], d.presets)),
    [config],
  )
  const [sel, set] = useState(() => initial(config)),
    [data, show] = useState<Record<string, Result>>({}),
    [width, resize] = useState(innerWidth),
    [fit, toggle] = useState(true),
    [refresh, reload] = useState<{ retry?: string[]; force?: boolean }>({})
  const [trend, inspect] = useState<Definition>()
  const [pick, select] = useState<PickValue>()
  const [drill, drilling] = useState(false)
  const [steps, remember] = useState<Cross[][]>([])
  const cross = steps.at(-1) ?? empty
  const analysis = useMemo(() => ({ ...sel, cross }), [sel, cross])
  function targets(p: Cross) {
    return Object.keys(charts).filter((id) => accepts(config, id, p))
  }
  function replaceSteps(next: Cross[][]) {
    const after = next.at(-1) ?? empty
    const retry = Object.keys(charts).filter((id) => {
      const relevant = (p: Cross) => accepts(config, id, p)
      return (
        !data[id] ||
        JSON.stringify(cross.filter(relevant)) !== JSON.stringify(after.filter(relevant))
      )
    })
    remember(next)
    reload({ retry })
    report('')
  }
  function push(next: Cross[]) {
    replaceSteps([...steps.slice(-39), next])
  }
  function chooseCross(p: Cross, add: boolean) {
    const ds = datasets[charts[p.source].dataset]
    if (
      p.fields[ds.dateField]?.some(
        (day) => day < sel.dateRange.start || day > sel.dateRange.end,
      )
    ) {
      report('선택한 날짜가 조회 기간 밖에 있습니다. 기간을 먼저 변경하세요.')
      return
    }
    if (!targets(p).length) {
      const labels = Object.keys(p.fields).map((k) => ds.dimensions[k].label)
      report(labels.join(' + ') + ' 조건을 함께 적용할 수 있는 다른 차트가 없습니다.')
      return
    }
    const next = toggleCross(cross, p, add)
    if (next.some((item) => Object.values(item.fields).some((v) => v.length > 500))) {
      report('한 차원에서 최대 500개까지 선택할 수 있습니다.')
      return
    }
    push(next)
  }
  function onPick(p: PickValue) {
    if (drill) select(p)
    else chooseCross({ source: p.chart.id, fields: { [p.step.field]: [p.step.value] } }, false)
  }
  const [batch, choose] = useState(sel.batch)
  const comparable = useMemo(
    () =>
      new Set(
        panels
          .filter(
            (c) =>
              !d.datePicker.single &&
              c.type === 'scorecard' &&
              c.comparison &&
              !c.timeRange?.mode,
          )
          .map((c) => c.id),
      ),
    [panels],
  )
  const [choice, compare] = useState<Comparison>(() =>
    initialComparison(new URLSearchParams(location.search), sel.dateRange),
  )
  const period = comparable.size ? compareRange(sel.dateRange, choice) : undefined
  const [range, edit] = useState(sel.dateRange)
  useEffect(() => {
    const fn = () => resize(innerWidth)
    addEventListener('resize', fn)
    return () => removeEventListener('resize', fn)
  }, [])
  useEffect(() => {
    const p = new URLSearchParams({ dashboard: d.id, ...sel.dateRange })
    if (period && choice.mode !== 'previous') {
      p.set('_compare', choice.mode)
      if (choice.mode === 'custom') p.set('_from', period.start)
    }
    if (sel.batch !== undefined) p.set('_batch', String(sel.batch))
    for (const [k, v] of Object.entries(sel.filters))
      if (v.length || d.filters.find((f) => f.id === k)?.default?.length)
        for (const s of v.length ? v : ['']) p.append(k, s)
    history.replaceState(null, '', '?' + p)
    const abort = new AbortController()
    const ids = refresh.retry ?? Object.keys(charts)
    show((old) =>
      refresh.retry
        ? Object.fromEntries(Object.entries(old).filter(([k]) => !ids.includes(k)))
        : {},
    )
    const visible = new Set<string>()
    for (const node of document.querySelectorAll<HTMLElement>('article section[data-chart]')) {
      const rect = node.getBoundingClientRect()
      if (rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth)
        visible.add(node.dataset.chart!)
    }
    const groups = batches(
      ids,
      new Set(ids.filter((k) => charts[k].type === 'scorecard')),
      visible,
    )
    void loadBatches(groups, abort.signal, async (list) => {
      try {
        const compareStart =
          choice.mode !== 'previous' && list.some((id) => comparable.has(id))
            ? period?.start
            : undefined
        const v = await api<Record<string, Result>>(
          'query',
          {
            dashboard: d.id,
            charts: list,
            ...analysis,
            compareStart,
            refresh: !!refresh.force,
          },
          abort.signal,
        )
        if (period) {
          for (const id of list) {
            if (comparable.has(id) && v[id]) {
              v[id].comparisonLabel = comparisons[choice.mode]
              v[id].comparisonDates =
                period.start === period.end ? period.start : period.start + ' – ' + period.end
            }
          }
        }
        if (!abort.signal.aborted) show((old) => ({ ...old, ...v }))
      } catch (e) {
        if (!abort.signal.aborted)
          show((old) => ({
            ...old,
            ...Object.fromEntries(list.map((k) => [k, { error: (e as Error).message }])),
          }))
      }
    })
    return () => abort.abort()
  }, [sel, refresh, choice, cross])
  function change(id: string, v: string[]) {
    reload({})
    set(applySelection(config, sel, id, v))
  }
  const [session, open] = useState<Session>()
  const { cache, sources, generation, refreshOptions } = useOptions(config, sel, !!session)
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
  const failed = Object.keys(data).filter((k) => data[k].error)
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
          {!!failed.length && Object.keys(data).length === Object.keys(charts).length && (
            <button onClick={() => reload({ retry: failed })}>
              실패한 차트 다시 시도 ({failed.length})
            </button>
          )}
          <button
            aria-pressed={drill}
            title="표와 그래프를 클릭했을 때의 동작 변경"
            onClick={() => drilling(!drill)}
          >
            {drill ? '클릭 동작 · 드릴다운' : '클릭 동작 · 교차 필터'}
          </button>
          {config.editor && <button onClick={start}>편집</button>}
          <button onClick={() => toggle(!fit)}>{fit ? '원본 크기' : '너비 맞춤'}</button>
          <button onClick={() => location.assign('?dashboard=' + d.id)}>초기화</button>
          <button
            className="primary"
            onClick={() => {
              refreshOptions()
              reload({ force: true })
            }}
          >
            ↻ 새로고침
          </button>
        </nav>
      </header>
      {period && (
        <ComparisonBar
          key={sel.dateRange.start + choice.mode}
          choice={choice}
          period={period}
          start={sel.dateRange.start}
          apply={(next) => {
            compare(next)
            // 비교와 무관한 완료된 표와 그래프는 그대로 유지한다.
            reload({
              retry: Object.keys(charts).filter((id) => comparable.has(id) || !data[id]),
            })
          }}
        />
      )}
      {trend && (
        <Trend
          config={config}
          sel={analysis}
          card={trend}
          choice={choice}
          close={() => inspect(undefined)}
        />
      )}
      {pick && (
        <Explore
          config={config}
          sel={analysis}
          pick={pick}
          close={() => select(undefined)}
          apply={() => {
            chooseCross(
              { source: pick.chart.id, fields: { [pick.step.field]: [pick.step.value] } },
              false,
            )
            select(undefined)
          }}
        />
      )}
      {!!steps.length && (
        <div className="crossBar">
          교차 필터
          {cross.map((p) => {
            const chart = charts[p.source]
            const ds = datasets[chart.dataset]
            const label = Object.entries(p.fields)
              .map(([k, v]) => ds.dimensions[k].label + ' · ' + v.join(', '))
              .join(' + ')
            return (
              <button
                key={p.source}
                title="이 선택 해제"
                onClick={() => push(cross.filter((x) => x !== p))}
              >
                {chart.title || chart.id} / {label} ({targets(p).length}개 차트) ×
              </button>
            )
          })}
          <button onClick={() => replaceSteps(steps.slice(0, -1))}>한 단계 취소</button>
          <button onClick={() => replaceSteps([])}>전체 해제</button>
        </div>
      )}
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
                if (!compareRange(range, choice)) compare({ mode: 'previous' })
                remember([])
                reload({})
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
              key={
                f.type === 'text'
                  ? JSON.stringify([f.id, sel.filters[f.id]])
                  : JSON.stringify([generation, sources[f.id].key])
              }
              {...{ f, sel, change, cache }}
              source={sources[f.id]}
              label={datasets[f.dataset].dimensions[f.field].label}
            />
          ))}
          <TrendContext.Provider value={d.datePicker.single ? null : inspect}>
            <CrossContext.Provider value={{ active: cross, drill, choose: chooseCross }}>
              <ExploreContext.Provider value={onPick}>
                {d.panels.map((p, i) => {
                  const c = panels[i]
                  return (
                    <section key={i} data-chart={c.id} style={place(p)}>
                      <Panel key={c.id} c={c} d={datasets[c.dataset]} result={data[c.id]} />
                    </section>
                  )
                })}
              </ExploreContext.Provider>
            </CrossContext.Provider>
          </TrendContext.Provider>
        </article>
      </main>
    </>
  )
}
