import { DimensionColors } from './DimensionColors'
import { TableContext } from './TableSettings'
import type { TableOptions } from '../types'
import { DiscussionContext, useDiscussion } from './Discussion'
import { FreeReport } from './FreeReport'
import type { PivotOrder } from '../utils/pivot'
import { MobileFilters } from './MobileFilters'
import { ReportContext, panelRef, metricDifference } from './MobileReport'
import { suggestedLayout } from '../utils/mobilePreset'
import MobileCanvas from './MobileCanvas'
import type { ReactNode } from 'react'
import { localConditions } from '../home/library'
import { useReportNavigation, type ReportIndex } from './ReportNavigation'
import { Navigation } from '../home/Navigation'
import { mobileRows, reportLayout } from '../utils/mobile'
import './mobile.css'
import { ExportContext } from './CsvExport'
import { ColumnSession } from './ColumnWidths'
import { Profile } from '../Profile'
import { useComparisonPanels } from './useComparisonPanels'
import { Views, saved, SortContext } from './Views'
import { restorePeriod, viewSchema, dashboardLink, filterParam, type Sorts } from '../utils/analysis'
import { yesterday } from '../utils/date'
import { PanelInfo } from './PanelInfo'
import { useState, useEffect, memo, useMemo, useRef } from 'react'
import { pickerSelection, resolvedChart } from '../utils/chart'
import { place } from '../utils/place'
import type { Config, Selection, Definition } from '../types'
import { api } from '../api'
import ComparisonBar from './ComparisonBar'
import { initialRange, initialComparison, compareRange, type Comparison } from '../utils/date'
import Chart from './Chart'
import Trend, { TrendContext } from './Trend'
import Explore, { ExploreContext } from './Explore'
import { applySelection, type PickValue } from '../utils/explore'
import Filter from './Filter'
import { BrushContext } from './Brush'
import { windowSelection, type Frame } from '../utils/brush'
import { CrossContext } from './Cross'
import { accepts, toggleCross, type Cross } from '../utils/cross'
import { useOptions } from './useOptions'
import Editor from '../editor/Editor'
import type { Session } from '../editor/model'

import { usePanelData, type Job } from './usePanelData'
import { periodBoxes } from '../editor/model'
import { PeriodControl } from './PeriodControls'
import PeriodComparison from './PeriodComparison'
import {
  panelKeys,
  defaultRange,
  resolveRanges,
  scopedSelection,
  validRange,
  readOverrides,
  type Override,
} from '../utils/date'

const Panel = memo(Chart)
const empty: Frame = { cross: [] }

function initial({ dashboard: d }: Config, report?: ReportIndex): Selection {
  const query = new URLSearchParams(location.search)
  const token = query.get('report.local')
  const p = report && token ? localConditions(report.id, d.id, token) : query
  let input = initialRange(p, d.timezone)
  const fallback = defaultRange(
    d.dateRanges?.find((r) => r.id === (d.datePicker.rangeId || 'primary')),
    d.timezone,
  )
  if (!(p.has('start') || p.has('end')) || !validRange(input)) input = fallback
  try {
    resolveRanges(
      d.dateRanges ?? [],
      input,
      readOverrides(d.dateRanges ?? [], p),
      d.timezone,
      d.datePicker.rangeId,
    )
  } catch {
    input = fallback
  }
  return {
    ...pickerSelection(
      d.datePicker,
      input,
      p.has('_batch') ? Number(p.get('_batch')) : undefined,
    ),
    filters: Object.fromEntries(
      d.filters.map((f) => [
        f.id,
        p.has(filterParam(f.id)) ? p.getAll(filterParam(f.id)).filter(Boolean) : f.default || [],
      ]),
    ),
  }
}
export default function Dashboard({ config, report }: { config: Config; report?: ReportIndex }) {
  const { dashboard: d, charts, datasets } = config
  const root = d.datePicker.rangeId || 'primary'
  const defs = d.dateRanges ?? []
  const names: Record<string, string> = {
    [root]: '조회 기간',
    ...Object.fromEntries(defs.map((r) => [r.id, r.label])),
  }
  const keys = useMemo(() => panelKeys(d.panels), [d])
  const layout = Object.fromEntries(d.panels.map((p, i) => [keys[i], p]))
  const owner = (id: string) => layout[id]?.rangeId || root
  const chartId = (id: string) => layout[id].chart
  const [viewId, protect] = useState(
    () => new URLSearchParams(location.search).get('view.local') ?? undefined,
  )
  const [initialView] = useState(viewId)
  const [view] = useState(() => {
    if (!viewId) return
    try {
      const found = saved(d.id).find((v) => v.id === viewId && v.schema === viewSchema(config))
      if (!found) return
      const restored = restorePeriod(found, yesterday(d.timezone))
      if (!validRange(restored.sel.dateRange)) return
      resolveRanges(defs, restored.sel.dateRange, restored.overrides, d.timezone, root)
      return { ...found, ...restored }
    } catch {
      return
    }
  })
  const [sorts, sort] = useState<Sorts>(view?.sorts ?? {})
  const [overrides, override] = useState(() => {
    if (view) return view.overrides
    const requested = readOverrides(defs, new URLSearchParams(location.search))
    try {
      resolveRanges(defs, initial(config, report).dateRange, requested, d.timezone, root)
      return requested
    } catch {
      return {} as typeof requested
    }
  })
  const panels = useMemo(
    () => d.panels.map((p) => resolvedChart(charts[p.chart], d.presets)),
    [config],
  )
  const [sel, set] = useState(() => view?.sel ?? initial(config, report)),
    [viewport, resize] = useState(() => document.documentElement.clientWidth),
    [fit, toggle] = useState(true),
    [refresh, reload] = useState<{ retry?: string[]; force?: boolean }>({})
  const [personal] = useState(() => !!report && new URLSearchParams(location.search).has('report.local'))
  const { width, sidebar, trigger } = useReportNavigation(
    report, d.id, viewport, sel, personal || viewId !== undefined,
  )
  const [session, open] = useState<Session>()
  const [mode, setMode] = useState(() => {
    try {
      return sessionStorage.getItem('flooks.layout') || 'auto'
    } catch {
      return 'auto'
    }
  })
  const {
    mobile,
    compact,
    scale: fitScale,
  } = reportLayout(width, matchMedia('(any-pointer: coarse)').matches, mode, d.canvas.width)
  const toolsButton = useRef<HTMLButtonElement>(null)
  const canvas = useRef<HTMLElement>(null)
  const [menu, showMenu] = useState(false)
  useEffect(() => {
    if (!compact || session) {
      showMenu(false)
      return
    }
    if (!menu) return
    const close = (e: PointerEvent) => {
      if (
        e.target instanceof Element &&
        !e.target.closest('#reportTools, [aria-controls="reportTools"], dialog')
      )
        showMenu(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        showMenu(false)
        toolsButton.current?.focus()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [menu, compact, session])
  const [filters, showFilters] = useState<string>()
  const closeFilters = () => showFilters(undefined)
  const [tableSettings, changeTables] = useState<Record<string, TableOptions>>({})
  const [orders] = useState(() => new Map<string, PivotOrder>())
  const [folds, fold] = useState<Record<number, boolean>>({})
  const custom = useMemo(
    () =>
      mobile
        ? (d.mobileLayout ??
          suggestedLayout(
            [
              ...periodBoxes(d).map(({ def }) => ({
                period: def.id,
                ref: 'period:' + def.id,
              })),
              ...(d.texts ?? []).map((t, i) => ({
                note: true,
                ref: 'texts:' + (t.mobileId || '@' + i),
              })),
              ...d.filters.map((f) => ({ filter: f.id, ref: 'filters:' + f.id })),
              ...d.panels.map((p, i) => ({
                chart: p.chart,
                ref: panelRef(p, i),
                legacy: !!p.mobile,
              })),
            ],
            d.id,
          ))
        : undefined,
    [mobile, d],
  )
  const visible = useMemo(
    () =>
      new Set(
        custom?.sections.flatMap((s, i) =>
          !custom.canvas && (folds[i] ?? s.collapsed) ? [] : s.rows.flat().map((c) => c.ref),
        ),
      ),
    [custom, folds],
  )

  const cells = useMemo(
    () => new Map(custom?.sections.flatMap((s) => s.rows.flat()).map((c) => [c.ref, c])),
    [custom],
  )
  function focusPeriod() {
    const n =
      custom?.sections.findIndex((s) =>
        s.rows.flat().some((c) => c.ref.startsWith('period:')),
      ) ?? -1
    if (n >= 0) fold((old) => ({ ...old, [n]: false }))
    requestAnimationFrame(() => {
      const target = canvas.current
      const input = target?.querySelector<HTMLInputElement>('.picker input')
      if (input) input.focus()
      else target?.querySelector<HTMLButtonElement>('.periodButton')?.click()
    })
  }
  const rows = useMemo(() => {
    if (!mobile)
      return d.panels
        .map((box, index) => ({ box, index, card: false, height: box.height }))
        .filter(({ box }) => !box.mobileOnly)
    const list = mobileRows(d.panels, (p) => charts[p.chart].type)
    if (!custom) return list.filter((row) => !row.hidden)
    const byRef = new Map(list.map((row) => [panelRef(row.box, row.index), row]))
    return Array.from(cells.values()).flatMap((c) => {
      const row = byRef.get(c.ref)
      return row
        ? [
            {
              ...row,
              height: c.frame && custom.canvas ? c.frame.height : (c.height ?? row.height),
            },
          ]
        : []
    })
  }, [d, charts, mobile, custom, cells])
  const [trend, inspect] = useState<Definition>()
  const [pick, select] = useState<PickValue>()
  const [drill, drilling] = useState(false)
  const [steps, remember] = useState<Frame[]>(
    view && (view.frame.cross.length || view.frame.interval) ? [view.frame] : [],
  )
  const frame = steps.at(-1) ?? empty
  const { cross, interval } = frame
  const filtering = !!interval || cross.length > 0
  const dates = useMemo(
    () => resolveRanges(defs, sel.dateRange, overrides, d.timezone, root),
    [d, sel.dateRange, overrides],
  )
  const selections = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(dates).map((id) => [id, scopedSelection(d, datasets, sel, dates, id)]),
      ),
    [d, sel, dates],
  )
  const datePick = (p: Cross) =>
    !!p.fields[datasets[charts[chartId(p.source)].dataset].dateField]
  const relevant = (id: string, group: string, p: Cross) =>
    (!datePick(p) || owner(p.source) === group) &&
    accepts(config, chartId(id), { ...p, source: chartId(p.source) })
  function targets(p: Cross) {
    return rows
      .map(({ index }) => keys[index])
      .filter(
        (k) =>
          relevant(k, owner(k), p) ||
          (!!layout[k].compareTo && relevant(k, layout[k].compareTo!, p)),
      )
  }
  function active(id: string, group = owner(id)) {
    const picks = cross
      .filter((p) => relevant(id, group, p))
      .map((p) => ({ ...p, source: chartId(p.source) }))
    const use =
      interval &&
      owner(interval.source) === group &&
      id !== interval.source &&
      !charts[chartId(id)].timeRange?.mode
    return windowSelection(config, selections[group], {
      cross: picks,
      interval: use ? interval : undefined,
    }).request
  }
  const analysis =
    interval && owner(interval.source) === root
      ? { dateRange: { start: interval.start, end: interval.end } }
      : selections[root]
  const paused = interval
    ? windowSelection(config, selections[owner(interval.source)], {
        cross: cross
          .filter((p) => owner(p.source) === owner(interval.source))
          .map((p) => ({ ...p, source: chartId(p.source) })),
        interval,
      }).paused
    : []
  function replaceSteps(next: Frame[]) {
    remember(next)
    setMessage('')
  }
  function updateRange(id: string, v: Override) {
    const next = { ...overrides, [id]: v }
    let resolved
    try {
      resolved = resolveRanges(defs, sel.dateRange, next, d.timezone, root)
    } catch {
      setMessage('연결된 기간을 계산할 수 없습니다.')
      return
    }
    override(next)
    updateDates(resolved)
  }
  function updateDates(next: typeof dates, nextSel = sel) {
    const changed = (id: string) => JSON.stringify(next[id]) !== JSON.stringify(dates[id])
    const filters = { ...sel.filters }
    for (const f of d.filters)
      if (f.field === datasets[f.dataset].dateField && changed(f.rangeId || root))
        filters[f.id] = []
    set({ ...nextSel, filters })
    if (!defs.length) remember([])
    else
      remember(
        steps
          .map((step) => ({
            cross: step.cross.filter((p) => !datePick(p) || !changed(owner(p.source))),
            interval:
              step.interval && changed(owner(step.interval.source))
                ? undefined
                : step.interval,
          }))
          .filter((step) => step.cross.length || step.interval),
      )
    setMessage('')
  }
  function commit(next: Frame) {
    replaceSteps([...steps.slice(-39), next])
  }
  function push(next: Cross[]) {
    commit({ cross: next, interval })
  }
  function applyBrush(source: string, labels: string[]) {
    const chart = charts[chartId(source)]
    if (chart.type === 'bar') {
      const pick = { source, fields: { [chart.x]: labels } }
      if (labels.length > 500 || !targets(pick).length) {
        setMessage('적용 가능한 대상이 없거나 선택한 범주가 500개를 넘습니다.')
        return
      }
      commit({
        cross: [...cross.filter((p) => chartId(p.source) !== chartId(source)), pick],
        interval,
      })
      return
    }
    const start = labels[0],
      end = labels.at(-1)!
    if (Date.parse(end) - Date.parse(start) >= 90 * 86400000) {
      setMessage('90일 이내의 구간을 선택하세요.')
      return
    }
    const next = { source, start, end }
    if (
      !rows
        .map(({ index }) => keys[index])
        .some(
          (id) =>
            id !== source &&
            (owner(id) === owner(source) || layout[id].compareTo === owner(source)) &&
            !charts[chartId(id)].timeRange?.mode,
        )
    ) {
      setMessage('기본 기간을 사용하는 다른 차트가 없습니다.')
      return
    }
    commit({ cross, interval: next })
  }

  function chooseCross(p: Cross, add: boolean) {
    const ds = datasets[charts[chartId(p.source)].dataset]
    if (
      p.fields[ds.dateField]?.some(
        (day) =>
          day < active(p.source).dateRange.start || day > active(p.source).dateRange.end,
      )
    ) {
      setMessage('선택한 날짜가 조회 기간 밖에 있습니다. 기간을 먼저 변경하세요.')
      return
    }
    if (!targets(p).length) {
      const labels = Object.keys(p.fields).map((k) => ds.dimensions[k].label)
      setMessage(labels.join(' + ') + ' 조건을 함께 적용할 수 있는 다른 차트가 없습니다.')
      return
    }
    const next = toggleCross(
      cross.filter((x) => x.source === p.source || chartId(x.source) !== chartId(p.source)),
      p,
      add,
    )
    if (next.some((item) => Object.values(item.fields).some((v) => v.length > 500))) {
      setMessage('한 차원에서 최대 500개까지 선택할 수 있습니다.')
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
  const [choice, compare] = useState<Comparison>(
    () =>
      view?.choice ?? initialComparison(new URLSearchParams(location.search), sel.dateRange),
  )
  const effectiveChoice: Comparison = compareRange(analysis.dateRange, choice)
    ? choice
    : { mode: 'previous' }
  const period = comparable.size
    ? compareRange(analysis.dateRange, effectiveChoice)
    : undefined
  const [range, edit] = useState(sel.dateRange)
  useEffect(() => {
    const fn = () => resize(document.documentElement.clientWidth)
    addEventListener('resize', fn)
    return () => removeEventListener('resize', fn)
  }, [])
  useEffect(() => {
    if (viewId !== undefined) {
      history.replaceState(null, '', dashboardLink(d.id, viewId, report?.id))
      return
    }
    if (personal) return
    const p = new URLSearchParams({ dashboard: d.id, ...dates[root] })
    if (report) p.set('report', report.id)
    if (comparable.size && choice.mode !== 'previous') {
      p.set('_compare', choice.mode)
      if (choice.mode === 'custom') p.set('_from', choice.custom!)
    }
    if (sel.batch !== undefined) p.set('_batch', String(sel.batch))
    for (const [k, v] of Object.entries(sel.filters))
      if (v.length || d.filters.find((f) => f.id === k)?.default?.length)
        for (const s of v.length ? v : ['']) p.append(filterParam(k), s)
    for (const [id, value] of Object.entries(overrides))
      p.set('range.' + id, typeof value === 'string' ? value : value.start + ',' + value.end)
    history.replaceState(null, '', '?' + p)
  }, [sel, choice, overrides, dates, viewId, report])
  const deferred = useComparisonPanels(config, keys, !!session, mobile, visible)
  const pending = (key: string) =>
    deferred(key) || (!!custom && !visible.has(panelRef(layout[key], keys.indexOf(key))))
  const panelJobs = (index: number): Job[] => {
    const key = keys[index]
    const chart = chartId(key)
    const selection = active(key)
    const compare = layout[key].compareTo
    const main: Job = {
      key,
      chart,
      selection,
      choice: comparable.has(chart)
        ? compareRange(selection.dateRange, choice)
          ? choice
          : { mode: 'previous' }
        : undefined,
    }
    return compare
      ? [main, { key: key + ':compare', chart, selection: active(key, compare) }]
      : [main]
  }
  const groups = d.panels.map((_, index) => panelJobs(index))
  const jobs = rows.flatMap(({ index }) => groups[index])
  const discussion = useDiscussion(config, groups.flat())
  const jobsByKey = new Map(jobs.map((job) => [job.key, job]))
  const ready = jobs.filter((j) => !pending(j.key.replace(/:compare$/, '')))
  const data = usePanelData(config, ready, refresh)
  function change(id: string, v: string[]) {
    reload({})
    set(applySelection(config, sel, id, v))
  }
  const { cache, sources, generation, refreshOptions } = useOptions(
    config,
    sel,
    !!session,
    selections,
  )
  const [message, setMessage] = useState('')
  async function start() {
    setMessage('편집 설정을 불러오는 중…')
    try {
      open(await api<Session>('dashboards/' + d.id + '?view=edit'))
      setMessage('')
    } catch (e) {
      setMessage(String(e))
    }
  }
  const failed = ready.map((j) => j.key).filter((k) => data[k]?.error)
  const scale = fit ? fitScale : 1
  const invalid =
    !range.start ||
    !range.end ||
    range.start > range.end ||
    Date.parse(range.end) - Date.parse(range.start) >= 90 * 86400000
  const refreshButton = (
    <button
      className="primary"
      aria-label="새로고침"
      title="새로고침"
      onClick={() => {
        refreshOptions()
        reload({ force: true })
      }}
    >
      {compact ? (
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" />
        </svg>
      ) : (
        '↻ 새로고침'
      )}
    </button>
  )
  const dateControls =
    d.datePicker.single || d.datePicker.parameter ? (
      <form
        className="picker"
        style={place(d.datePicker)}
        onSubmit={(e) => {
          e.preventDefault()
          if (!invalid) {
            if (!compareRange(range, choice)) compare({ mode: 'previous' })
            const selection = pickerSelection(d.datePicker, range, batch)
            try {
              updateDates(
                resolveRanges(defs, selection.dateRange, overrides, d.timezone, root),
                {
                  ...sel,
                  ...selection,
                },
              )
            } catch {
              setMessage('연결된 기간을 계산할 수 없습니다.')
            }
          }
        }}
      >
        <input
          type="date"
          required
          aria-label="시작일"
          value={range.start}
          onChange={(e) =>
            edit(pickerSelection(d.datePicker, { ...range, start: e.target.value }).dateRange)
          }
        />
        {!d.datePicker.single && (
          <input
            type="date"
            required
            aria-label="종료일"
            value={range.end}
            onChange={(e) => edit({ ...range, end: e.target.value })}
          />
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
    ) : (
      periodBoxes(d).map(({ def, box }) => {
        const parent = def.relativeTo
        return (
          <PeriodControl
            key={def.id}
            def={def}
            box={box}
            dates={dates[def.id]}
            zone={d.timezone}
            parent={parent ? { name: names[parent], dates: dates[parent] } : undefined}
            mode={overrides[def.id] ?? def.preset}
            apply={(v) => {
              if (def.id !== root || parent) {
                updateRange(def.id, v)
                return
              }
              if (typeof v === 'string') return
              try {
                const next = resolveRanges(defs, v, overrides, d.timezone, root)
                if (!compareRange(v, choice)) compare({ mode: 'previous' })
                updateDates(next, { ...sel, dateRange: v })
              } catch {
                setMessage('연결된 기간을 계산할 수 없습니다.')
              }
            }}
          />
        )
      })
    )
  const filterControls = d.filters.map((f) => (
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
  ))
  const filterButtons = d.filters.map((f) => (
    <button className="mobileFilter" key={f.id} onClick={() => showFilters(f.id)}>
      {datasets[f.dataset].dimensions[f.field].label} ·{' '}
      {sel.filters[f.id]?.join(', ') || '전체'} ▾
    </button>
  ))
  const nodes = new Map<string, ReactNode>()
  if (custom || session) {
    const periods = periodBoxes(d)
    ;(Array.isArray(dateControls) ? dateControls : [dateControls]).forEach((node, i) =>
      nodes.set('period:' + periods[i].def.id, node),
    )
    ;(session ? filterControls : filterButtons).forEach((node, i) =>
      nodes.set('filters:' + d.filters[i].id, node),
    )
  }
  if (session)
    return (
      <Editor
        controls={nodes}
        initialMobile={mobile}
        overridesFromReport={overrides}
        session={session}
        selection={sel}
        data={data}
        close={() => open(undefined)}
      />
    )
  const panelNodes = rows.map(({ box: p, index: i, card, height }) => {
    const key = keys[i]
    const source = panels[i].id === key ? panels[i] : { ...panels[i], id: key }
    const c =
      mobile && (source.type === 'line' || source.type === 'bar' || defs.length)
        ? {
            ...source,
            inset: 0,
            title: defs.length
              ? names[owner(key)] +
                ' · ' +
                (source.title ||
                  datasets[source.dataset].metrics[source.metric]?.label ||
                  p.chart)
              : source.title,
          }
        : source
    const other = p.compareTo
    return (
      <section
        key={key}
        data-panel={key}
        data-chart={p.chart}
        data-period={owner(key)}
        data-card={card}
        style={mobile ? { height } : place(p)}
      >
        <ExportContext.Provider
          value={{
            dashboard: d.id,
            chart: p.chart,
            title: c.title,
            details: {
              config,
              job: jobsByKey.get(key)!,
              paired: jobsByKey.get(key + ':compare'),
              result: data[key],
            },
          }}
        >
          <DiscussionContext.Provider value={discussion.context?.(key, p.chart) ?? null}>
            <ColumnSession>
              {pending(key) ? (
                <div className="loading">화면에 표시되면 조회합니다</div>
              ) : other ? (
                <PeriodComparison
                  additive={config.additive?.[p.chart]}
                  c={c}
                  d={datasets[c.dataset]}
                  a={data[key]}
                  b={data[key + ':compare']}
                  dates={[active(key).dateRange, active(key, other).dateRange]}
                  labels={[names[owner(key)], names[other]]}
                />
              ) : (
                <Panel c={c} d={datasets[c.dataset]} result={data[key]} />
              )}
            </ColumnSession>
          </DiscussionContext.Provider>
        </ExportContext.Provider>
      </section>
    )
  })
  if (custom) {
    d.texts?.forEach((t, i) =>
      nodes.set(
        'texts:' + (t.mobileId || '@' + i),
        <div style={{ whiteSpace: 'pre-wrap', fontSize: t.size, color: t.color }}>
          {t.text}
        </div>,
      ),
    )
    panelNodes.forEach((node, i) => {
      const p = rows[i].box
      nodes.set(panelRef(p, rows[i].index), node)
    })
  }
  return (
    <>
      {sidebar}
      <div style={sidebar ? { marginLeft: viewport - width } : undefined}>
      {discussion.dialog}
      {mobile && filters !== undefined && (
        <MobileFilters
          focus={filters}
          config={config}
          selection={sel}
          dates={dates}
          close={closeFilters}
          apply={(next) => {
            set(next)
            reload({})
            closeFilters()
          }}
        />
      )}
      <header className={compact ? 'phoneHeader' : 'reportHeader'}>
        {trigger ?? (compact ? (
          <Navigation />
        ) : (
          <a href="/" aria-label="홈" style={{ textDecoration: 'none' }}>
            <b>
              <i>F</i> flooks
            </b>
          </a>
        ))}
        <span title={d.title}>{d.title}</span>
        {compact && <Profile />}
        {compact && (
          <div className="quickActions">
            {mobile &&
              (!custom || Array.from(cells.keys()).some((k) => k.startsWith('period:'))) && (
                <button onClick={focusPeriod}>
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    aria-hidden
                  >
                    <rect x="3" y="5" width="18" height="16" rx="3" />
                    <path d="M3 10h18M8 3v4m8-4v4" />
                  </svg>
                  기간
                </button>
              )}
            {mobile && !!d.filters.length && (
              <button aria-expanded={filters !== undefined} onClick={() => showFilters('')}>
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  aria-hidden
                >
                  <path d="M3 6h18M6 12h12m-9 6h6" />
                </svg>
                필터 <span>{d.filters.filter((f) => sel.filters[f.id]?.length).length}</span>
              </button>
            )}
            {refreshButton}
            <button
              aria-expanded={menu}
              aria-label="더보기"
              title="더보기"
              ref={toolsButton}
              aria-controls="reportTools"
              onClick={() => showMenu(!menu)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                {[5, 12, 19].map((x) => (
                  <circle key={x} cx={x} cy="12" r="2" />
                ))}
              </svg>
            </button>
          </div>
        )}
        <nav id="reportTools" hidden={compact && !menu}>
          <select
            className="viewMode"
            aria-label="대시보드 보기"
            value={mode}
            onChange={(e) => {
              try {
                sessionStorage.setItem('flooks.layout', e.target.value)
              } catch {}
              toolsButton.current?.focus()
              setMode(e.target.value)
              showMenu(false)
            }}
          >
            <option value="auto">자동 보기</option>
            <option value="mobile">모바일 보기</option>
            <option value="desktop">데스크톱 보기</option>
          </select>
          {discussion.button}
          <Views
            report={report?.id}
            config={config}
            active={viewId}
            protect={protect}
            state={{
              sel,
              choice,
              sorts,
              frame,
              overrides: Object.fromEntries(
                defs
                  .filter((r) => r.id !== root || r.relativeTo)
                  .map((r) => [r.id, overrides[r.id] ?? r.preset ?? dates[r.id]]),
              ),
            }}
          />
          {!filtering && !!steps.length && (
            <button onClick={() => replaceSteps(steps.slice(0, -1))}>
              교차 필터 해제 취소
            </button>
          )}
          <PanelInfo
            key={String(mobile)}
            config={config}
            jobs={jobs}
            pending={pending}
            data={data}
            names={names}
          />
          {!!failed.length && ready.every((j) => data[j.key]) && (
            <button onClick={() => reload({ retry: failed })}>
              실패한 차트 다시 시도 ({failed.length})
            </button>
          )}
          <button
            aria-pressed={drill}
            title="표와 그래프를 클릭했을 때의 동작 변경"
            onClick={() => {
              drilling(!drill)
              showMenu(false)
            }}
          >
            {drill ? '클릭 동작 · 드릴다운' : '클릭 동작 · 교차 필터'}
          </button>
          {config.editor && <button onClick={start}>편집</button>}
          {!mobile && (
            <button onClick={() => toggle(!fit)}>{fit ? '원본 크기' : '너비 맞춤'}</button>
          )}
          <button onClick={() => location.assign(dashboardLink(d.id, undefined, report?.id))}>초기화</button>
          {!compact && refreshButton}
          {!compact && <Profile />}
        </nav>
      </header>
      {period && (
        <ComparisonBar
          key={analysis.dateRange.start + effectiveChoice.mode}
          choice={effectiveChoice}
          period={period}
          start={analysis.dateRange.start}
          apply={compare}
        />
      )}
      {drill && (
        <div className="drillMode">
          <span>드릴다운 · 항목을 선택해 상세 분석</span>
          <button onClick={() => drilling(false)}>교차 필터로 전환</button>
        </div>
      )}
      {trend && (
        <Trend
          config={config}
          sel={active(trend.id)}
          card={{ ...trend, id: chartId(trend.id) }}
          choice={
            compareRange(active(trend.id).dateRange, choice) ? choice : { mode: 'previous' }
          }
          close={() => inspect(undefined)}
        />
      )}
      {pick && (
        <Explore
          config={config}
          sel={active(pick.chart.id)}
          pick={{ ...pick, chart: { ...pick.chart, id: chartId(pick.chart.id) } }}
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
      {filtering && (
        <div className="crossBar">
          교차 필터
          {interval && (
            <>
              <button title="날짜 구간 해제" onClick={() => commit({ cross })}>
                {defs.length ? names[owner(interval.source)] + ' · ' : ''}
                {charts[chartId(interval.source)].title || interval.source} · {interval.start}{' '}
                – {interval.end} ×
              </button>
              {!!paused.length && <small>기간 충돌로 일시 중지 · {paused.join(', ')}</small>}
              {effectiveChoice !== choice && (
                <small>직접 지정한 비교일 대신 직전 기간 적용 중</small>
              )}
            </>
          )}
          {cross.map((p) => {
            const chart = charts[chartId(p.source)]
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
      {viewId && !view && initialView === viewId && (
        <div className="notice">저장된 보기를 찾을 수 없어 기본 설정을 표시합니다.</div>
      )}
      {message && <div className="notice">{message}</div>}
      {config.warning && (
        <div className="notice">마지막 정상 설정을 표시합니다 · {config.warning}</div>
      )}
      {mobile && d.filters.some((f) => sel.filters[f.id]?.length) && (
        <div className="activeConditions">
          {d.filters.map(
            (f) =>
              !!sel.filters[f.id]?.length && (
                <button key={f.id} onClick={() => change(f.id, [])}>
                  {datasets[f.dataset].dimensions[f.field].label} ·{' '}
                  {sel.filters[f.id].join(', ')} ×
                </button>
              ),
          )}
        </div>
      )}
      <DimensionColors.Provider value={d.dimensionColors || {}}>
      <main
        className={mobile ? 'phoneMain' : undefined}
        style={
          mobile
            ? undefined
            : { width: d.canvas.width * scale, height: d.canvas.height * scale }
        }
      >
        <article
          ref={canvas}
          className={
            mobile ? (custom?.canvas ? 'mobileGrid freeReport' : 'mobileGrid') : undefined
          }
          data-filters={filters !== undefined}
          style={
            mobile
              ? { background: d.canvas.background }
              : { ...d.canvas, transform: 'scale(' + scale + ')' }
          }
        >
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
          {mobile && !custom && !!d.texts?.length && (
            <details className="mobileNotes">
              <summary>대시보드 설명</summary>
              {d.texts.map((t, i) => (
                <p key={i}>{t.text}</p>
              ))}
            </details>
          )}
          {!mobile &&
            d.texts?.map(
              (t, i) =>
                !t.mobileOnly && (
                  <strong key={i} style={{ ...place(t), fontSize: t.size, color: t.color }}>
                    {t.text}
                  </strong>
                ),
            )}
          {!custom && (
            <>
              {Array.isArray(dateControls)
                ? dateControls.filter((_, i) => !periodBoxes(d)[i].box.mobileOnly)
                : dateControls}
              {!mobile && filterControls.filter((_, i) => !d.filters[i].mobileOnly)}
            </>
          )}
          <TableContext.Provider
            value={{
              settings: tableSettings,
              set: (id, t) =>
                changeTables((prev) => {
                  const next = { ...prev }
                  if (t) next[id] = t
                  else delete next[id]
                  return next
                }),
            }}
          >
            <ReportContext.Provider value={{ mobile, orders }}>
              <SortContext.Provider
                value={{
                  sorts,
                  set: (id, value) => sort((prev) => ({ ...prev, [id]: value })),
                }}
              >
                <BrushContext.Provider
                  value={{ interval, dates: !d.datePicker.single, apply: applyBrush }}
                >
                  <TrendContext.Provider value={d.datePicker.single ? null : inspect}>
                    <CrossContext.Provider
                      value={{ active: cross, drill, choose: chooseCross }}
                    >
                      <ExploreContext.Provider value={onPick}>
                        {mobile && !custom && !rows.length && !!d.panels.length && (
                          <div className="notice">모바일에 표시할 차트가 없습니다.</div>
                        )}
                        {custom?.canvas ? (
                          <FreeReport layout={custom} nodes={nodes} width={width} />
                        ) : custom ? (
                          <MobileCanvas
                            folds={folds}
                            onFold={(n, v) =>
                              fold((old) => (old[n] === v ? old : { ...old, [n]: v }))
                            }
                            afterRow={(row) => metricDifference(config, keys, data, row)}
                            layout={custom}
                            render={(cell) => nodes.get(cell.ref)}
                          />
                        ) : (
                          panelNodes
                        )}
                      </ExploreContext.Provider>
                    </CrossContext.Provider>
                  </TrendContext.Provider>
                </BrushContext.Provider>
              </SortContext.Provider>
            </ReportContext.Provider>
          </TableContext.Provider>
        </article>
      </main>
      </DimensionColors.Provider>
      </div>
    </>
  )
}