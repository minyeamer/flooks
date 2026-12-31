import Preflight from './Preflight'
import type { Finding } from './inspectDraft'
import { SettingsSearch } from './StyleTools'
import { DimensionColors } from '../components/DimensionColors'
import { graphs } from '../utils/graph'
import { mobileAttributes, mobileVars, CellContext } from '../components/mobileAppearance'
import { cells, freeLayout, project, projectCharts, storeFree } from './freeLayout'
import { FreeTools } from './FreeTools'
import './free.css'
import { metricDifference } from '../components/MobileReport'
import type { ReactNode } from 'react'
import { itemRef } from './layout'
import { detach } from './layout'
import MobileEditor from './MobileEditor'
import { Profile } from '../Profile'
import { filterParam, impact } from '../utils/analysis'
import { memo, useMemo, useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Box, Definition, Result, Selection } from '../types'
import { pickerSelection, resolvedChart } from '../utils/chart'
import './properties.css'
import { fieldProblem, previewError, reuse } from './preview'
import { place } from '../utils/place'
import { periodText } from '../components/PeriodControls'
import { Periods } from './Periods'
import PeriodComparison from '../components/PeriodComparison'
import { resolveRanges, type Overrides, scopedSelection, panelKeys } from '../utils/date'
import Chart from '../components/Chart'
import {
  begin,
  fresh,
  addPeriod,
  placeChart,
  operations,
  clipboardJSON,
  pasteJSON,
  move,
  serialize,
  selectionFor,
  signature,
  type Draft,
  type Item,
  type Session,
} from './model'
import { GalleryDialog } from './ChartGallery'
import { replaceChart } from './gallery'
import { types } from '../home/library'
import { Properties, createItem } from './Properties'
import {
  expand,
  selectItems,
  translate,
  within,
  revise,
  removeSelected,
  type Guides,
} from './canvas'
import DeveloperTools from './DeveloperTools'
import { SelectionTools } from './SelectionTools'
import './editor.css'

const Preview = memo(function Preview({
  chart,
  session,
  result,
  width,
  height,
}: {
  chart: Definition
  session: Session
  result?: Result
  width: number
  height: number
}) {
  const c = {
    ...chart,
    style: chart.style || {},
    legend: chart.legend || {},
    timeRange: chart.timeRange || {},
    sort: chart.sort || {},
  }
  const d = session.datasets[c.dataset]
  if (!result)
    return (
      <div className="loading">
        {c.title || d.metrics[c.metric]?.label || c.id} · 미리보기 필요
      </div>
    )
  return (
    <Chart key={width + 'x' + height + JSON.stringify(c.sort)} c={c} d={d} result={result} />
  )
})

type Props = {
  controls: Map<string, ReactNode>
  initialMobile: boolean
  overridesFromReport?: Overrides
  session: Session
  selection: Selection
  data: Record<string, Result>
  close: () => void
}
export default function Editor({
  controls,
  initialMobile,
  session: original,
  selection,
  data,
  close,
  overridesFromReport,
}: Props) {
  const [base] = useState(() => begin(original))
  const [history, setHistory] = useState({
    past: [] as Draft[],
    now: base,
    future: [] as Draft[],
  })
  const source = history.now
  const [mobile, previewMobile] = useState(
    initialMobile || document.documentElement.clientWidth <= 768,
  )
  const [rowsMode, setRowsMode] = useState(false)
  const free = mobile && (!rowsMode || !!source.mobileLayout?.canvas)
  const [gallery, showGallery] = useState<number>()
  const [copiedStyle, copyStyleFrom] = useState<Definition>()
  const [tab, setTab] = useState('데이터')
  const [keys, select] = useState<string[]>([])
  const layout = useMemo(
    () =>
      free
        ? freeLayout(source, original.resolved.id, original.resolved.canvas.background)
        : undefined,
    [free, source, original],
  )
  const d = layout?.canvas ? { ...original.resolved, canvas: layout.canvas } : original.resolved
  const s = free ? { ...original, resolved: d } : original
  const projected = useMemo(() => (layout ? project(source, layout) : source), [source, layout])
  const draft = layout ? { ...projected, charts: projectCharts(source, layout, keys) } : source
  const placed = new Map(cells(layout).map((c) => [c.ref, c]))
  const visible = (i: Item) => (free ? placed.has(i.key) : !i.box.mobileOnly)
  const { charts } = draft
  const items = draft.items.filter((i) => visible(i) || (mobile && !free))
  const [review, reviewing] = useState(false)
  // A finding opens one chart even when its placement belongs to a selection group.
  const [targetKeys, target] = useState<string[]>()
  const selected = (keys === targetKeys ? keys : expand(items, keys))
    .map((k) => items.find((i) => i.key === k))
    .filter((i): i is Item => !!i)
  const item = selected.length === 1 ? selected[0] : undefined
  const locked = selected.some((i) => i.box.locked)
  const [wideLayers, showWideLayers] = useState(true)
  const [phoneLayers, showPhoneLayers] = useState(false)
  const [zoom, setZoom] = useState(0),
    [width, resize] = useState(innerWidth)
  const layers = width <= 820 ? phoneLayers : wideLayers
  const showLayers = width <= 820 ? showPhoneLayers : showWideLayers
  const [snap, setSnap] = useState(true)
  const [multi, setMulti] = useState(false)
  const [pan, setPan] = useState(false)
  const space = useRef(false)
  const scale =
    zoom ||
    Math.max(
      0.15,
      Math.min(1, (width - (width <= 820 ? 24 : layers ? 592 : 368)) / d.canvas.width),
    )
  const [outline, mark] = useState<Box>()
  const [guides, guide] = useState<Guides>({})
  const [transient, draw] = useState<Draft>()
  const [tools, openTools] = useState(false)
  const [clip, showClip] = useState<string>()
  const [message, report] = useState(''),
    [busy, wait] = useState(false)
  const [previews, setPreviews] = useState<{ scope: string; chart: Definition; data: Result }[]>([])
  const [fieldDrag, setFieldDrag] = useState(false)
  const [automatic, setAutomatic] = useState(false)
  const [pending, setPending] = useState('')
  const [failure, setFailure] = useState({ key: '', message: '' })
  const active = useRef<AbortController | null>(null)
  const dirty = base !== source
  const stage = useRef<HTMLDivElement>(null)
  const gesture = useRef<{
    mode: 'pan' | 'select' | 'move'
    x: number
    y: number
    corner: string
    list: Item[]
    originX: number
    originY: number
    next?: Draft
    area?: Box
    shift: boolean
  } | null>(null)
  function choose(i: Item, shift = false) {
    select(
      selectItems(
        items,
        selected.map((a) => a.key),
        i.key,
        shift,
      ),
    )
  }
  function all() {
    select(items.map((i) => i.key))
  }
  const picker = draft.items.find((i) => i.kind === 'datePicker')!.box
  const sel = {
    ...selectionFor(s, draft, selection),
    ...pickerSelection(picker, selection.dateRange, selection.batch),
  }
  const pickerChanged =
    picker.parameter !== d.datePicker.parameter ||
    sel.batch !== selection.batch ||
    sel.dateRange.end !== selection.dateRange.end
  const conditions = draft.items
    .filter((i) => i.kind === 'filters')
    .map(({ box: { field, operator, scope, id } }) => ({ field, operator, scope, id }))
  const doc = serialize(original, source).dashboard
  const root = picker.rangeId || 'primary'
  const defs = draft.dateRanges ?? []
  const overrides =
    JSON.stringify(defs) === JSON.stringify(d.dateRanges ?? [])
      ? (overridesFromReport ?? {})
      : {}
  const dates = resolveRanges(defs, sel.dateRange, overrides, d.timezone, root)
  const originalDates = resolveRanges(
    d.dateRanges ?? [],
    selection.dateRange,
    overrides,
    d.timezone,
    d.datePicker.rangeId,
  )
  const names = {
    [root]: '조회 기간',
    ...Object.fromEntries(defs.map((r) => [r.id, r.label])),
  } as Record<string, string>
  const effects = new Map<string, ReturnType<typeof impact>>()
  if (item && ['filters', 'period', 'datePicker'].includes(item.kind)) {
    const f = item.kind === 'filters' ? item.box : undefined
    const period = f ? undefined : item.kind === 'datePicker' ? root : item.box.id
    for (const target of items) {
      if (!target.box.chart) continue
      const box = target.box
      effects.set(
        target.key,
        impact(doc, s.datasets, { ...box, chart: target.box.chart }, f, period),
      )
    }
  }
  const initialKeys = panelKeys(d.panels)
  const keysByItem = new Map(
    base.items.filter((i) => i.box.chart).map((i, index) => [i.key, initialKeys[index]]),
  )
  const scoped = (id?: string) => scopedSelection(doc, s.datasets, sel, dates, id)
  const scopeKey = (c: Definition, id?: string) =>
    JSON.stringify([c.id, conditions, scoped(id), picker.parameter])
  const previewKey = (c: Definition, i: Item) =>
    JSON.stringify([
      i.key,
      signature(c),
      !!c.showTotals,
      scopeKey(c, i.box.rangeId || root),
      i.box.compareTo && scopeKey(c, i.box.compareTo),
    ])
  const changedFilters =
    JSON.stringify(conditions) !==
      JSON.stringify(
        (s.document.dashboard.filters || []).map(({ field, operator, scope, id }) => ({
          field,
          operator,
          scope,
          id,
        })),
      ) || JSON.stringify(sel.filters) !== JSON.stringify(selection.filters)
  function result(c: Definition, i: Item, other = false) {
    if (fieldProblem(c, s.datasets[c.dataset])) return
    const id = (other ? i.box.compareTo : i.box.rangeId) || root
    const before = base.items.find((b) => b.key === i.key)?.box
    const was = other ? before?.compareTo : before?.rangeId || root
    const original = before?.chart ? base.charts[before.chart] : undefined
    const scope = scopeKey(c, id)
    for (const entry of previews) {
      if (entry.scope !== scope) continue
      const hit = reuse(entry.chart, c, entry.data)
      if (hit) return hit
    }
    if (
      !pickerChanged &&
      !changedFilters &&
      original &&
      (before?.chart === c.id ||
        !conditions.some((f) => f.scope?.includes(c.id) || f.scope?.includes(original.id))) &&
      id === was &&
      JSON.stringify(originalDates[id]) === JSON.stringify(dates[id])
    ) {
      return reuse(original, c, data[keysByItem.get(i.key)! + (other ? ':compare' : '')])
    }
  }
  function label(i: Item) {
    const b = i.box
    if (b.chart) {
      const c = charts[b.chart]
      return (
        (defs.length ? names[b.rangeId || root] + ' · ' : '') +
        (placed.get(i.key)?.chartTitle ||
          c.title ||
          s.datasets[c.dataset].metrics[c.metric]?.label ||
          c.id)
      )
    }
    if (i.kind === 'texts') return b.text || '텍스트'
    if (i.kind === 'filters')
      return (
        s.datasets[
          b.dataset || charts[draft.items.find((a) => a.box.chart)?.box.chart ?? '']?.dataset
        ]?.dimensions[b.field!]?.label || b.field!
      )
    if (i.kind === 'period' || defs.length) return '기간 필터 · ' + names[b.id || root]
    return '조회 기간'
  }
  function toSource(next: Draft) {
    return free
      ? storeFree(
          source,
          draft,
          next,
          selected.map((i) => i.key),
          original.resolved.canvas,
        )
      : next
  }
  function commit(next: Draft) {
    if (busy || next === draft) return
    commitSource(toSource(next))
  }
  function commitSource(next: Draft) {
    report('')
    setHistory({ past: [...history.past.slice(-79), source], now: next, future: [] })
  }
  function step(redo = false) {
    if (busy) return
    const { past, future } = history
    if (redo && future.length)
      setHistory({ past: [...past, source], now: future[0], future: future.slice(1) })
    if (!redo && past.length)
      setHistory({ past: past.slice(0, -1), now: past.at(-1)!, future: [source, ...future] })
    report('')
  }
  function patch(i: Item, values: Partial<Item['box']>) {
    commit({
      ...draft,
      items: draft.items.map((a) =>
        a.key === i.key ? { ...a, box: { ...a.box, ...values } } : a,
      ),
    })
  }
  function add(next: Draft) {
    commit(next)
    select(next.items.slice(draft.items.length).map((i) => i.key))
    requestAnimationFrame(() =>
      stage.current
        ?.querySelector('[data-active="true"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    )
  }
  function remove() {
    if (locked || !selected.length || (!free && !selected.some((i) => i.kind !== 'datePicker')))
      return
    try {
      if (free) {
        const mobileLayout = structuredClone(layout!)
        detach(mobileLayout, new Set(selected.map((i) => i.key)))
        commit({ ...draft, mobileLayout })
        select([])
        return
      }
      const next = removeSelected(draft, selected)
      const removed = new Set(selected.filter((i) => i.kind !== 'datePicker').map((i) => i.key))
      if (
        next.mobileLayout?.sections.some((s) => s.rows.flat().some((c) => removed.has(c.ref)))
      ) {
        if (!confirm('모바일 배치에서도 해당 요소가 제거됩니다. 원본을 삭제할까요?')) return
        next.mobileLayout = structuredClone(next.mobileLayout)
        detach(next.mobileLayout, removed)
      }
      commit(next)
      select([])
    } catch (e) {
      report((e as Error).message)
    }
  }
  function duplicate() {
    if (locked) return
    try {
      if (item && (item.kind === 'period' || item.kind === 'datePicker')) {
        add(addPeriod(draft, d.canvas, item))
        return
      }
      if (selected.some((i) => i.kind === 'period')) {
        report('기간 필터는 개별 복제하세요.')
        return
      }
      add(pasteJSON(draft, s, clipboardJSON(draft, selected), true))
    } catch (e) {
      report((e as Error).message)
    }
  }
  async function paste(text: string) {
    if (busy) return
    wait(true)
    try {
      const next = pasteJSON(draft, s, text)
      const doc = serialize(original, toSource(next))
      const response = await fetch('/api/v1/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: doc.revision, operations: operations(s, doc) }),
      })
      if (!response.ok) throw Error((await response.json()).error)
      showClip(undefined)
      add(next)
    } catch (e) {
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  function copy() {
    try {
      showClip(clipboardJSON(draft, selected))
    } catch (e) {
      report((e as Error).message)
    }
  }
  function layer(front: boolean) {
    if (!item) return
    const levels = items.map(
      (i) =>
        i.box.z ??
        (i.kind === 'filters' || i.kind === 'datePicker' || i.kind === 'period' ? 2 : 0),
    )
    patch(item, { z: front ? Math.max(...levels, 2) + 1 : Math.min(...levels, 0) - 1 })
  }
  function jump(f: Finding) {
    reviewing(false)
    previewMobile(f.mobile)
    setRowsMode(false)
    showPhoneLayers(false)
    setTab(f.tab)
    const ids = [f.key]
    target(ids)
    select(ids)
    requestAnimationFrame(() => {
      stage.current
        ?.querySelector('[data-key="' + f.key + '"]')
        ?.scrollIntoView({ block: 'center', inline: 'center' })
      const button = document.querySelector<HTMLButtonElement>(
        '.inspector .propertyTabs button[aria-pressed=true]',
      )
      button?.scrollIntoView({ block: 'nearest' })
      button?.focus({ preventScroll: true })
    })
  }
  async function request() {
    if (busy) return
    active.current?.abort()
    wait(true)
    report('')
    try {
      const body = serialize(original, source)
      const response = await fetch('/api/v1/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: body.revision, operations: operations(s, body) }),
      })
      if (response.status === 409)
        throw Error(
          '외부에서 설정이 변경되었습니다. 초안을 유지했습니다. 변경 내용을 확인하고 다시 열어 주세요.',
        )
      if (!response.ok) throw Error('저장할 수 없습니다. 변경 권한과 설정을 확인하세요.')
      window.onbeforeunload = null
      const url = new URL(location.href)
      if (JSON.stringify(defs) !== JSON.stringify(d.dateRanges ?? [])) {
        for (const name of [...url.searchParams.keys()])
          if (name.startsWith('range.') || name === 'start' || name === 'end')
            url.searchParams.delete(name)
      }
      if (picker.parameter !== d.datePicker.parameter) url.searchParams.delete('_batch')
      for (const f of d.filters) {
        const after = body.dashboard.filters?.find((a) => a.id === f.id)
        if (
          !after ||
          after.field !== f.field ||
          JSON.stringify(after.default || []) !== JSON.stringify(f.default || [])
        )
          url.searchParams.delete(filterParam(f.id))
      }
      location.replace(url)
    } catch (e) {
      reviewing(false)
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    const fn = () => resize(innerWidth)
    addEventListener('resize', fn)
    return () => removeEventListener('resize', fn)
  }, [])
  useEffect(() => {
    if (dirty)
      window.onbeforeunload = (e) => {
        e.preventDefault()
        e.returnValue = true
      }
    return () => {
      window.onbeforeunload = null
    }
  }, [dirty])
  useEffect(() => {
    function ignore(e: Event) {
      return (
        busy ||
        review ||
        gallery !== undefined ||
        !!gesture.current ||
        tools ||
        clip !== undefined ||
        (e.target instanceof Element &&
          e.target.matches('input,textarea,select,[contenteditable]'))
      )
    }
    function onKey(e: KeyboardEvent) {
      if (ignore(e)) return
      const mod = e.ctrlKey || e.metaKey,
        k = e.key.toLowerCase()
      if (mod && k === 'z') step(e.shiftKey)
      else if (mod && k === 'y') step(true)
      else if (mod && k === 's') {
        if (dirty) reviewing(true)
      } else if (mobile && !free) return
      else if (mod && k === 'a') all()
      else if (k === 'escape') {
        select([])
        setPan(false)
      } else if (k === ' ' && !(e.target instanceof HTMLButtonElement)) space.current = true
      else if (!locked && selected.length && mod && k === 'd') duplicate()
      else if (!locked && selected.length && mod && k === 'g') {
        if (
          !e.shiftKey &&
          (selected.length < 2 || selected.some((i) => i.kind === 'datePicker'))
        )
          return
        const group = e.shiftKey ? undefined : crypto.randomUUID()
        commit(revise(draft, selected, () => ({ group })))
      } else if (k === 'delete' || k === 'backspace') remove()
      else if (selected.length && !locked && k.startsWith('arrow')) {
        const n = e.shiftKey ? 10 : 1
        const { next } = translate(
          draft,
          selected,
          k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0,
          k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0,
          d.canvas,
        )
        if (next !== draft) commit(next)
      } else return
      e.preventDefault()
    }
    function onCopy(e: ClipboardEvent) {
      if ((mobile && !free) || ignore(e) || !selected.length || !e.clipboardData) return
      try {
        e.clipboardData.setData('text/plain', clipboardJSON(draft, selected))
        e.preventDefault()
      } catch (e) {
        report(String(e))
      }
    }
    function onPaste(e: ClipboardEvent) {
      if ((mobile && !free) || ignore(e) || !e.clipboardData) return
      e.preventDefault()
      void paste(e.clipboardData.getData('text/plain'))
    }
    function release(e: KeyboardEvent) {
      if (e.key === ' ') space.current = false
    }
    function blur() {
      space.current = false
    }
    addEventListener('keydown', onKey)
    addEventListener('keyup', release)
    addEventListener('blur', blur)
    addEventListener('copy', onCopy)
    addEventListener('paste', onPaste)
    return () => {
      removeEventListener('keydown', onKey)
      removeEventListener('keyup', release)
      removeEventListener('blur', blur)
      removeEventListener('copy', onCopy)
      removeEventListener('paste', onPaste)
    }
  })
  function start(e: PointerEvent<HTMLElement>, i?: Item) {
    if (busy || !e.isPrimary || e.button > 1) return
    e.stopPropagation()
    e.preventDefault()
    const root = stage.current!
    root.focus({ preventScroll: true })
    const rect = root.querySelector('article')!.getBoundingClientRect()
    const mode = pan || space.current || e.button === 1 ? 'pan' : i ? 'move' : 'select'
    let list = selected
    if (mode === 'move' && i) {
      if (e.shiftKey || multi) {
        choose(i, true)
        return
      }
      if (!selected.includes(i)) {
        const members = expand(items, [i.key])
        list = items.filter((a) => members.includes(a.key))
        choose(i)
      }
      if (list.some((a) => a.box.locked)) return
    }
    if (mode === 'select' && !e.shiftKey) select([])
    root.setPointerCapture(e.pointerId)
    gesture.current = {
      mode,
      x: e.clientX,
      y: e.clientY,
      corner: (e.target as HTMLElement).dataset.corner || '',
      list,
      shift: e.shiftKey,
      originX: mode === 'pan' ? root.scrollLeft : (e.clientX - rect.left) / scale,
      originY: mode === 'pan' ? root.scrollTop : (e.clientY - rect.top) / scale,
    }
  }
  function drag(e: PointerEvent) {
    const g = gesture.current
    if (!g || !e.isPrimary) return
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y
    if (g.mode === 'pan') {
      stage.current!.scrollTo(g.originX - dx, g.originY - dy)
      return
    }
    const x = Math.round(dx / scale),
      y = Math.round(dy / scale)
    if (g.mode === 'select') {
      g.area = {
        x: g.originX + Math.min(0, x),
        y: g.originY + Math.min(0, y),
        width: Math.abs(x),
        height: Math.abs(y),
      }
      mark(g.area)
      return
    }
    if (!x && !y) {
      draw(undefined)
      guide({})
      g.next = undefined
      return
    }
    if (g.corner) {
      g.next = revise(draft, g.list, (i) =>
        move({ ...i.box, x: i.box.x ?? 0, y: i.box.y ?? 0 }, x, y, g.corner, d.canvas),
      )
    } else {
      const result = translate(draft, g.list, x, y, d.canvas, snap && !e.altKey ? 5 / scale : 0)
      g.next = result.next
      guide(result.guides)
    }
    draw(g.next)
  }
  function finish(cancel = false) {
    const g = gesture.current
    gesture.current = null
    draw(undefined)
    guide({})
    mark(undefined)
    if (cancel || !g) return
    if (g.area && g.area.width > 1 && g.area.height > 1) {
      select(
        Array.from(
          new Set([...(g.shift ? g.list.map((i) => i.key) : []), ...within(items, g.area)]),
        ),
      )
    }
    if (g.next && g.next !== draft) commit(g.next)
  }
  const c = item?.box.chart ? charts[item.box.chart] : null
  const selectedKey = item && c ? previewKey(c, item) : ''
  function needsPreview(chart: Definition, target: Item) {
    return !result(chart, target) || (!!target.box.compareTo && !result(chart, target, true))
  }
  async function queryChart(target: Item, onlyMissing = false) {
    const chart = charts[target.box.chart!]
    const key = previewKey(chart, target)
    if (busy || pending === key || fieldProblem(chart, s.datasets[chart.dataset])) return
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    setPending(key)
    setFailure({ key: '', message: '' })
    try {
      const body = serialize(original, source)
      const entries: typeof previews = []
      for (const other of [false, true]) {
        const id = other ? target.box.compareTo : target.box.rangeId || root
        if (!id || (onlyMissing && result(chart, target, other))) continue
        const response = await fetch('/api/v1/validate', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: body.revision,
            operations: operations(s, body),
            preview: { ...scoped(id), dashboard: d.id, charts: [chart.id] },
          }),
        })
        if (response.status === 409)
          throw Error('설정이 변경되었습니다. 초안을 확인한 뒤 다시 열어 주세요.')
        const json = await response.json().catch(() => ({}))
        if (!response.ok) throw Error(previewError(json.error || '', response.status))
        const data = json[chart.id]
        if (!data || data.error) throw Error(previewError(data?.error || ''))
        if (controller.signal.aborted) return
        entries.push({ scope: scopeKey(chart, id), chart, data })
      }
      setPreviews((old) => [...entries, ...old].slice(0, 16))
    } catch (e) {
      if (!controller.signal.aborted) setFailure({ key, message: (e as Error).message })
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending('')
      }
    }
  }
  useEffect(() => {
    setFailure((old) => (old.key ? { key: '', message: '' } : old))
    return () => active.current?.abort()
  }, [selectedKey])
  const shouldQuery =
    automatic &&
    !fieldDrag &&
    gallery === undefined &&
    !busy &&
    !pending &&
    item &&
    c &&
    !(mobile && !free) &&
    failure.key !== selectedKey &&
    !fieldProblem(c, s.datasets[c.dataset]) &&
    needsPreview(c, item)
  useEffect(() => {
    if (!shouldQuery || !item) return
    const timer = window.setTimeout(() => void queryChart(item, true), 650)
    return () => window.clearTimeout(timer)
  }, [selectedKey, shouldQuery])

  function notice(chart: Definition, target: Item) {
    const key = previewKey(chart, target)
    const problem = fieldProblem(chart, s.datasets[chart.dataset])
    const previousError =
      result(chart, target)?.error || (target.box.compareTo && result(chart, target, true)?.error)
    const error =
      (failure.key === key && failure.message) ||
      (pending !== key && previousError && previewError(previousError))
    if (!problem && !error && pending !== key && !needsPreview(chart, target)) return null
    return (
      <div className="previewNotice" role="status">
        <b>{label(target)}</b>
        <span>
          {problem ||
            error ||
            (pending === key
              ? '조회 중…'
              : chart.type === 'pivot' || (chart.type === 'table' && chart.showTotals)
                ? '정확한 합계와 그룹별 집계를 위해 조회가 필요합니다.'
                : '현재 필드와 조회 조건에 맞는 결과가 없습니다.')}
        </span>
        {!problem && pending !== key && (
          <button
            disabled={busy}
            title="BigQuery 조회 비용이 발생할 수 있습니다"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => void queryChart(target, !error)}
          >
            이 차트 조회
          </button>
        )}
      </div>
    )
  }
  const kinds: Record<string, string> = {
    texts: '텍스트',
    filters: '필터',
    ...(!picker.single && !picker.parameter ? { period: '기간 필터' } : {}),
  }
  const inspection = review && (
    <Preflight
      s={original}
      draft={source}
      busy={busy}
      close={() => reviewing(false)}
      save={request}
      jump={jump}
    />
  )
  const toolbar = (
    <header>
      <a
        href="/"
        className="editorHome"
        aria-label="Flooks 홈"
        onClick={(e) => {
          if (busy) e.preventDefault()
        }}
      >
        <b>
          <i>F</i> flooks
        </b>
      </a>
      <span>{d.title}</span>
      <small>{dirty ? '저장 전' : '편집 모드'}</small>
      <nav>
        <button disabled={!history.past.length} onClick={() => step()}>
          ↶ 실행 취소
        </button>
        <button disabled={!history.future.length} onClick={() => step(true)}>
          ↷ 다시 실행
        </button>
        <button
          aria-pressed={!mobile}
          onClick={() => {
            previewMobile(false)
            select([])
            setZoom(0)
          }}
        >
          데스크톱
        </button>
        <button
          aria-pressed={mobile}
          onClick={() => {
            previewMobile(true)
            select([])
            setZoom(0)
          }}
        >
          모바일
        </button>
        {mobile && (
          <button
            onClick={() => {
              if (free && source.mobileLayout?.canvas) {
                if (
                  !confirm('행 배치로 바꾸면 자유 배치 좌표를 사용하지 않습니다. 계속할까요?')
                )
                  return
                const mobileLayout = structuredClone(source.mobileLayout)
                delete mobileLayout.canvas
                commit({ ...draft, mobileLayout })
              }
              setRowsMode(free)
              select([])
              setZoom(0)
            }}
          >
            {free ? '행 배치' : '자유 배치'}
          </button>
        )}
        {(!mobile || free) && (
          <>
            <button aria-pressed={layers} onClick={() => showLayers(!layers)}>
              레이어
            </button>
            <button aria-pressed={multi} onClick={() => setMulti(!multi)}>
              다중 선택
            </button>
            <button aria-pressed={snap} onClick={() => setSnap(!snap)}>
              스냅
            </button>
            <button aria-pressed={pan} onClick={() => setPan(!pan)}>
              화면 이동
            </button>
            <button aria-label="축소" onClick={() => setZoom(Math.max(0.25, scale - 0.1))}>
              −
            </button>
            <button title="원본 크기" onClick={() => setZoom(1)}>
              {Math.round(scale * 100)}%
            </button>
            <button aria-label="확대" onClick={() => setZoom(Math.min(3, scale + 0.1))}>
              ＋
            </button>
            <button onClick={() => setZoom(0)}>너비 맞춤</button>
          </>
        )}
        <button
          disabled={busy}
          onClick={() => {
            if (!dirty || confirm('저장하지 않은 변경을 버릴까요?')) close()
          }}
        >
          취소
        </button>
        <button disabled={busy} onClick={() => reviewing(true)}>
          게시 전 검사
        </button>
        <button className="primary" disabled={!dirty || busy} onClick={() => reviewing(true)}>
          저장
        </button>
        <Profile />
      </nav>
    </header>
  )
  if (mobile && !free)
    return (
      <div className="studio mobileStudio">
        {inspection}
        {toolbar}
        <DimensionColors.Provider value={draft.dimensionColors || {}}>
        <MobileEditor
          {...{ draft, commit, label, message, busy }}
          boardId={d.id}
          afterRow={(refs) => {
            if (refs.length !== 2) return null
            const placed = items.filter((i) => i.kind === 'panels')
            const data = Object.fromEntries(
              placed
                .filter((i) => refs.includes(i.key))
                .map((i) => [i.key, result(charts[i.box.chart!], i)]),
            )
            return metricDifference(
              { dashboard: { ...doc, datePicker: picker }, charts, datasets: s.datasets },
              placed.map((i) => i.key),
              data,
              refs,
              true,
            )
          }}
          background={d.canvas.background}
          render={(i, height, width) => {
            const b = i.box
            if (i.kind === 'texts')
              return <div style={{ whiteSpace: 'pre-wrap' }}>{b.text}</div>
            if (
              !b.chart &&
              base.items.some((original) => original.key === i.key && original.box === b) &&
              controls.has(itemRef(i))
            )
              return controls.get(itemRef(i))
            if (i.kind === 'filters')
              return (
                <div className="control">
                  {label(i)} {sel.filters[b.id!]?.join(', ')} ▾
                </div>
              )
            if (!b.chart)
              return (
                <div className="periodButton" data-label={label(i)}>
                  <span>{periodText(dates[b.id || root])}</span> ▾
                </div>
              )
            const a = {
              ...resolvedChart(charts[b.chart!], draft.presets),
              inset: 0,
              title: label(i),
            }
            const info = notice(a, i)
            if (info) return info
            return b.compareTo && dates[b.compareTo] ? (
              <PeriodComparison
                c={a}
                d={s.datasets[a.dataset]}
                a={result(a, i)}
                b={result(a, i, true)}
                labels={[names[b.rangeId || root], names[b.compareTo]]}
                dates={[dates[b.rangeId || root], dates[b.compareTo]]}
              />
            ) : (
              <Preview
                chart={a}
                session={s}
                width={width}
                height={height}
                result={result(a, i)}
              />
            )
          }}
        />
        </DimensionColors.Provider>
      </div>
    )
  return (
    <div className="studio canvasStudio" data-free={free} data-layers={layers}>
      {gallery !== undefined && (
        <GalleryDialog
          datasets={
            gallery
              ? s.datasets
              : Object.fromEntries(
                  Object.entries(s.datasets).filter(([, ds]) =>
                    source.items.every(
                      (i) => i.kind !== 'filters' || i.box.scope?.length || ds.dimensions[i.box.field!],
                    ),
                  ),
                )
          }
          current={gallery && c ? source.charts[c.id] : undefined}
          count={gallery}
          sums={c ? s.sumMetrics?.[c.dataset] : undefined}
          compare={!!gallery && !!item?.box.compareTo}
          sharedCompare={
            !!gallery && !!c && source.items.some((i) => i.box.chart === c.id && i.box.compareTo)
          }
          close={() => showGallery(undefined)}
          apply={(next, copy) => {
            if (gallery && item) {
              commitSource(replaceChart(source, item.key, next, copy, s.usage))
            } else {
              const id = fresh(next.type, { ...charts, ...s.usage })
              const created = { ...draft, charts: { ...charts, [id]: { ...next, id } } }
              add(placeChart(created, id, d.canvas))
              setTab('데이터')
            }
            showGallery(undefined)
          }}
        />
      )}
      {tools && item && (
        <DeveloperTools
          {...{ item, draft, session: s, selection: scoped(item.box.rangeId) }}
          close={() => openTools(false)}
          apply={(next) => {
            commit(next)
            openTools(false)
          }}
        />
      )}
      {inspection}
      {toolbar}
      {layers && (
        <div className="layers">
          <div>
            <b>레이어 · {items.length}</b>
            <button disabled={busy} onClick={all}>
              전체 선택
            </button>
          </div>
          {(['panels', 'filters', 'texts', 'datePicker', 'period'] as const).map((kind, n) => {
            const rows = items.filter((i) => i.kind === kind)
            return rows.length ? (
              <details key={kind} open>
                <summary>
                  {['차트', '필터', '텍스트', '조회 기간', '기간 필터'][n]} · {rows.length}
                </summary>
                {rows.map((i) => (
                  <button
                    key={i.key}
                    disabled={busy}
                    aria-pressed={selected.includes(i)}
                    title={label(i)}
                    onClick={(e) => {
                      choose(i, e.shiftKey || multi)
                      if (width <= 820 && !multi) showPhoneLayers(false)
                      stage.current?.focus({ preventScroll: true })
                      stage.current
                        ?.querySelector('[data-key="' + i.key + '"]')
                        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                    }}
                  >
                    {i.box.locked ? '🔒 ' : i.box.group ? '▣ ' : ''}
                    {label(i)}
                  </button>
                ))}
              </details>
            ) : null
          })}
        </div>
      )}
      <div
        className="workspace"
        data-pan={pan}
        tabIndex={-1}
        ref={stage}
        onPointerDown={(e) => {
          const root = e.currentTarget
          const rect = root.getBoundingClientRect()
          if (
            e.clientX - rect.left < root.clientWidth &&
            e.clientY - rect.top < root.clientHeight
          )
            start(e)
        }}
        onLostPointerCapture={() => {
          if (gesture.current) finish(true)
        }}
        onPointerMove={drag}
        onPointerUp={() => finish()}
        onPointerCancel={() => finish(true)}
      >
        <DimensionColors.Provider value={draft.dimensionColors || {}}>
        <main
          className={free ? 'mobileGrid editSheet' : undefined}
          style={{ width: d.canvas.width * scale, height: d.canvas.height * scale }}
        >
          <article style={{ ...d.canvas, transform: 'scale(' + scale + ')' }}>
            {(['texts', 'datePicker', 'period', 'filters', 'panels'] as const).flatMap((kind) =>
              (transient || draft).items
                .filter((i) => i.kind === kind && visible(i))
                .map((i) => {
                  const b = i.box,
                    a = b.chart ? source.charts[b.chart] : null,
                    cell = placed.get(i.key)
                  const info = a && notice(a, i)
                  return (
                    <div
                      className={'object ' + kind + (free ? ' mobileCell' : '')}
                      {...mobileAttributes(cell)}
                      key={i.key}
                      data-key={i.key}
                      data-impact={effects.get(i.key)?.applies}
                      title={effects.get(i.key)?.reason}
                      data-locked={!!b.locked}
                      data-active={selected.some((a) => a.key === i.key)}
                      aria-label={label(i)}
                      style={{ ...place(b), ...mobileVars(cell) }}
                      onPointerDown={(e) => start(e, i)}
                    >
                      <CellContext.Provider value={cell}>
                        {info || (
                          <section inert data-card={free && a?.type === 'scorecard'}>
                            {a && b.compareTo && dates[b.compareTo] ? (
                              <PeriodComparison
                                c={a}
                                d={s.datasets[a.dataset]}
                                a={result(a, i)}
                                b={result(a, i, true)}
                                labels={[names[b.rangeId || root], names[b.compareTo]]}
                                dates={[dates[b.rangeId || root], dates[b.compareTo]]}
                              />
                            ) : a ? (
                              <Preview
                                chart={resolvedChart(a, draft.presets)}
                                session={s}
                                width={b.width}
                                height={b.height}
                                result={result(a, i)}
                              />
                            ) : kind === 'texts' ? (
                              <strong style={{ color: b.color, fontSize: b.size }}>{b.text}</strong>
                            ) : kind === 'filters' ? (
                              <div className="control">
                                {label(i)}　{sel.filters[b.id!]?.join(', ')} ▾
                              </div>
                            ) : !picker.single && !picker.parameter ? (
                              <div className="periodButton" style={{ height: '100%' }}>
                                <span>{periodText(dates[b.id || root])}</span>
                                <span>▾</span>
                              </div>
                            ) : (
                              <div className="picker">
                                {sel.dateRange.start}
                                {!picker.single && ' – ' + sel.dateRange.end}{' '}
                                {picker.options?.find((o) => o.value === sel.batch)?.label} 적용
                              </div>
                            )}
                          </section>
                        )}
                      </CellContext.Provider>
                      {!locked &&
                        item?.key === i.key &&
                        ['nw', 'ne', 'sw', 'se'].map((k) => (
                          <i key={k} data-corner={k} style={{ cursor: k + '-resize' }} />
                        ))}
                    </div>
                  )
                }),
            )}
            {outline && <div className="marquee" style={place(outline)} />}
            {guides.x !== undefined && (
              <div className="snapline vertical" style={{ left: guides.x }} />
            )}
            {guides.y !== undefined && (
              <div className="snapline horizontal" style={{ top: guides.y }} />
            )}
          </article>
        </main>
        </DimensionColors.Provider>
      </div>
      <div className="inspector">
        {message && (
          <div role="alert" className="notice">
            {message}
          </div>
        )}
        <fieldset disabled={busy}>
          {layout && !selected.length && (
            <FreeTools {...{ layout, draft, commit, label, select }} />
          )}
          <button onClick={() => showGallery(0)}>＋ 차트 추가</button>
          <div className="tools">
            <select
              aria-label="요소 추가"
              value=""
              onChange={(e) => {
                try {
                  add(
                    e.target.value === 'period'
                      ? addPeriod(draft, d.canvas)
                      : createItem(e.target.value, draft, s),
                  )
                } catch (e) {
                  report((e as Error).message)
                }
              }}
            >
              <option value="" disabled>
                ＋ 기타 요소
              </option>
              {Object.entries(kinds).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              aria-label="배치 선택"
              value={item?.key || ''}
              onChange={(e) => {
                select(expand(items, e.target.value ? [e.target.value] : []))
                stage.current?.focus()
              }}
            >
              <option value="">전체 배치 ({items.length})</option>
              {items.map((i, n) => (
                <option key={i.key} value={i.key}>
                  {n + 1}. {label(i)}
                </option>
              ))}
            </select>
          </div>
          <select
            aria-label="기존 차트 배치"
            value=""
            onChange={(e) => add(placeChart(draft, e.target.value, d.canvas))}
          >
            <option value="" disabled>
              ＋ 기존 차트 배치 (공유)
            </option>
            {Object.values(charts).map((a) => (
              <option key={a.id} value={a.id}>
                {a.title || s.datasets[a.dataset].metrics[a.metric]?.label || a.type} · {a.id}
              </option>
            ))}
          </select>
          <div className="tools">
            <button
              onClick={copy}
              disabled={!selected.some((i) => i.kind !== 'datePicker' && i.kind !== 'period')}
            >
              JSON 복사
            </button>
            <button onClick={() => showClip('')}>JSON 붙여넣기</button>
          </div>
          {clip !== undefined && (
            <div className="list">
              <label>
                클립보드 JSON
                <textarea
                  rows={7}
                  value={clip}
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => showClip(e.target.value)}
                />
              </label>
              <div>
                <button onClick={() => showClip(undefined)}>닫기</button>
                <button
                  disabled={!clip}
                  onClick={() =>
                    navigator.clipboard
                      .writeText(clip)
                      .then(() => showClip(undefined))
                      .catch(() => report('텍스트를 선택해 직접 복사하세요.'))
                  }
                >
                  복사하기
                </button>
                <button disabled={!clip} onClick={() => paste(clip)}>
                  붙여넣기
                </button>
              </div>
            </div>
          )}
          {selected.length > 0 && (
            <div className="tools">
              <button onClick={() => select([])}>{selected.length}개 선택 해제</button>
              <button
                onClick={() =>
                  commit(revise(draft, selected, () => ({ locked: locked ? undefined : true })))
                }
              >
                {locked ? '잠금 해제' : '잠금'}
              </button>
            </div>
          )}
          {!!effects.size && (
            <details className="filterImpact">
              <summary>
                적용 패널 {[...effects.values()].filter((v) => v.applies).length} /{' '}
                {effects.size}
              </summary>
              {items.map((i) => {
                const effect = effects.get(i.key)
                return (
                  effect && (
                    <p key={i.key} data-match={effect.applies}>
                      {label(i)} · {effect.applies ? '적용' : '제외'} · {effect.reason}
                    </p>
                  )
                )
              })}
            </details>
          )}
          {locked ? (
            <p>잠긴 배치는 잠금을 해제한 후 편집할 수 있습니다.</p>
          ) : selected.length > 1 ? (
            <SelectionTools
              draft={draft}
              session={s}
              list={selected}
              commit={commit}
              duplicate={duplicate}
              remove={remove}
            />
          ) : !item ? (
            <div className="guide">
              <h2>캔버스 편집</h2>보고서에서 요소를 선택하거나 위 목록에서 원하는 배치를
              찾으세요.
              <p>
                Shift 클릭 또는 빈 곳을 드래그해 여러 요소를 선택하세요. Space를 누른 채
                드래그하면 화면을 이동합니다.
              </p>
              방향키　1 px 이동
              <br />
              Shift + 방향키　10 px 이동
              <br />⌘ / Ctrl + D　복제
              <br />⌘ / Ctrl + Z　실행 취소
            </div>
          ) : (
            <>
              {item.kind !== 'period' && (
                <button onClick={() => openTools(true)}>개발자 도구</button>
              )}
              <h2>{c?.graph ? graphs[c.graph] : types[c?.type || item.kind] || kinds[item.kind] || '조회 기간'}</h2>
              <div className="actions">
                <button
                  disabled={item.kind === 'datePicker' && !!(picker.single || picker.parameter)}
                  onClick={duplicate}
                >
                  복제
                </button>
                <button onClick={() => layer(true)}>맨 앞</button>
                <button onClick={() => layer(false)}>맨 뒤</button>
                <button disabled={!free && item.kind === 'datePicker'} onClick={remove}>
                  {free ? '배치 빼기' : '삭제'}
                </button>
              </div>
              {c && (
                <>
                  <SettingsSearch key={item.key} c={c} switchTab={setTab} />
                  <div className="propertyTabs">
                    {['데이터', '스타일', '배치'].map((t) => (
                      <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
                        {t}
                      </button>
                    ))}
                  </div>
                  <p className="scopeTag" data-mobile={free}>
                    {tab === '배치'
                      ? free
                        ? '모바일 전용 배치'
                        : '데스크톱 배치'
                      : tab === '스타일'
                        ? free
                          ? '모바일 전용 · 이 배치에 적용'
                          : '공통 스타일 · 모바일 개별 설정이 우선합니다'
                        : free
                          ? '데이터는 공통 · 제목은 모바일 전용'
                          : '데스크톱과 모바일 공통 데이터'}
                  </p>
                </>
              )}
              {(!c || tab === '배치') && (
                <div className="geometry">
                  {(['x', 'y', 'width', 'height'] as const).map((k, n) => (
                    <label key={k}>
                      {['X', 'Y', '너비', '높이'][n]}
                      <input
                        type="number"
                        min={n < 2 ? 0 : 1}
                        value={item.box[k] ?? 0}
                        onChange={(e) => patch(item, { [k]: Number(e.target.value) })}
                      />
                    </label>
                  ))}
                </div>
              )}
              {(!c || tab === '데이터') && (
                <Periods
                  key={item.key}
                  item={item}
                  draft={draft}
                  session={s}
                  commit={commit}
                  patch={(v) => patch(item, v)}
                />
              )}
              {c && tab !== '배치' && (
                <>
                  <button
                    className="preview"
                    disabled={pending === selectedKey || !!fieldProblem(c, s.datasets[c.dataset])}
                    onClick={() => queryChart(item)}
                  >
                    {pending === selectedKey ? '조회 중…' : '데이터 미리보기'}
                  </button>
                  <label className="autoPreview">
                    <input
                      type="checkbox"
                      checked={automatic}
                      onChange={(e) => setAutomatic(e.target.checked)}
                    />
                    자동 미리보기
                  </label>
                  <small>새 조회 시 BigQuery 비용이 발생할 수 있습니다.</small>
                </>
              )}
              {item.kind !== 'period' &&
                !(item.kind === 'datePicker' && defs.length > 0) &&
                (!c || tab !== '배치') && (
                  <Properties
                    copiedStyle={copiedStyle}
                    copyStyleFrom={copyStyleFrom}
                    rows={c && tab === '스타일' ? result(c, item)?.rows || [] : []}
                    dragging={setFieldDrag}
                    gallery={showGallery}
                    tab={tab}
                    commit={commit}
                    key={item.key}
                    {...{ item, draft, session: s }}
                    patch={(v) => patch(item, v)}
                    chart={(v) => commit({ ...draft, charts: { ...charts, [v.id]: v } })}
                  />
                )}
            </>
          )}
        </fieldset>
      </div>
    </div>
  )
}
