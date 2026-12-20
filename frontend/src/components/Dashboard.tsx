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
import { useOptions } from './useOptions'
import Editor from '../editor/Editor'
import type { Session } from '../editor/model'

import { batches, loadBatches } from '../utils/queue'

const Panel = memo(Chart)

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
  const [historySteps, remember] = useState<{ label: string; before: Selection }[]>([])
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
          { dashboard: d.id, charts: list, ...sel, compareStart, refresh: !!refresh.force },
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
  }, [sel, refresh, choice])
  function change(id: string, v: string[]) {
    remember([])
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
          sel={sel}
          card={trend}
          choice={choice}
          close={() => inspect(undefined)}
        />
      )}
      {pick && (
        <Explore
          config={config}
          sel={sel}
          pick={pick}
          close={() => select(undefined)}
          apply={(id, v) => {
            const label = datasets[pick.chart.dataset].dimensions[pick.step.field].label
            remember([
              ...historySteps,
              { label: label + ' · ' + (v[0] || '전체'), before: sel },
            ])
            set(applySelection(config, sel, id, v))
            reload({})
            select(undefined)
          }}
        />
      )}
      {!!historySteps.length && (
        <div className="crossBar">
          교차 필터
          {historySteps.map((item, i) => (
            <button
              key={i}
              title="이 단계 직전으로 돌아가기"
              onClick={() => {
                set(item.before)
                remember(historySteps.slice(0, i))
                reload({})
              }}
            >
              {item.label} ↶
            </button>
          ))}
          <button
            onClick={() => {
              set(historySteps[0].before)
              remember([])
              reload({})
            }}
          >
            모두 되돌리기
          </button>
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
            <ExploreContext.Provider value={select}>
              {d.panels.map((p, i) => {
                const c = panels[i]
                return (
                  <section key={i} data-chart={c.id} style={place(p)}>
                    <Panel key={c.id} c={c} d={datasets[c.dataset]} result={data[c.id]} />
                  </section>
                )
              })}
            </ExploreContext.Provider>
          </TrendContext.Provider>
        </article>
      </main>
    </>
  )
}
