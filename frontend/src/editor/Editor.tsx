import { memo, useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Box, Definition, Result, Selection } from '../types'
import { place } from '../utils/place'
import Chart from '../components/Chart'
import {
  begin,
  placeChart,
  operations,
  copyItem,
  move,
  serialize,
  selectionFor,
  signature,
  type Draft,
  type Item,
  type Session,
} from './model'
import { Properties, createItem } from './Properties'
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
      <div className="loading">{c.title || d.metrics[c.metric]?.label || c.id} · 미리보기 필요</div>
    )
  return <Chart key={width + 'x' + height + JSON.stringify(c.sort)} c={c} d={d} result={result} />
})

type Props = {
  session: Session
  selection: Selection
  data: Record<string, Result>
  close: () => void
}
export default function Editor({ session: s, selection, data, close }: Props) {
  const d = s.resolved
  const [base] = useState(() => begin(s))
  const [history, setHistory] = useState({ past: [] as Draft[], now: base, future: [] as Draft[] })
  const draft = history.now
  const { items, charts } = draft
  const [selected, select] = useState('')
  const item = items.find((i) => i.key === selected)
  const [fit, toggle] = useState(true),
    [width, resize] = useState(innerWidth)
  const scale = fit ? Math.max(0.4, Math.min(1, (width - 368) / d.canvas.width)) : 1
  const [message, report] = useState(''),
    [busy, wait] = useState(false)
  const [previews, setPreviews] = useState<Record<string, Result>>({})
  const dirty = base !== draft
  const stage = useRef<HTMLDivElement>(null)
  const gesture = useRef<{
    item: Item
    x: number
    y: number
    corner: string
    target: HTMLElement
    box?: Box
  } | null>(null)
  const sel = selectionFor(s, draft, selection)
  const conditions = items
    .filter((i) => i.kind === 'filters')
    .map(({ box: { field, operator, scope, id } }) => ({ field, operator, scope, id }))
  const queryKey = (c: Definition) => JSON.stringify([c.id, signature(c), conditions, sel])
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
  function result(c: Definition) {
    const original = base.charts[c.id]
    return (
      previews[queryKey(c)] ??
      (!changedFilters && original && signature(c) === signature(original) ? data[c.id] : undefined)
    )
  }
  function label(i: Item) {
    const b = i.box
    if (b.chart) {
      const c = charts[b.chart]
      return c.title || s.datasets[c.dataset].metrics[c.metric]?.label || c.id
    }
    if (i.kind === 'texts') return b.text || '텍스트'
    if (i.kind === 'filters')
      return (
        s.datasets[b.dataset || charts[items.find((a) => a.box.chart)!.box.chart!].dataset]?.dimensions[
          b.field!
        ]?.label || b.field!
      )
    return '조회 기간'
  }
  function commit(next: Draft) {
    if (busy) return
    report('')
    setHistory({ past: [...history.past.slice(-79), draft], now: next, future: [] })
  }
  function step(redo = false) {
    if (busy) return
    const { past, future } = history
    if (redo && future.length)
      setHistory({ past: [...past, draft], now: future[0], future: future.slice(1) })
    if (!redo && past.length)
      setHistory({ past: past.slice(0, -1), now: past.at(-1)!, future: [draft, ...future] })
    report('')
  }
  function patch(i: Item, values: Partial<Item['box']>) {
    commit({
      ...draft,
      items: items.map((a) => (a.key === i.key ? { ...a, box: { ...a.box, ...values } } : a)),
    })
  }
  function add(next: Draft) {
    commit(next)
    const a = next.items.at(-1)!
    select(a.key)
    requestAnimationFrame(() =>
      stage.current
        ?.querySelector('[data-active="true"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    )
  }
  function remove() {
    if (!item || item.kind === 'datePicker') return
    let rest = items.filter((i) => i !== item)
    const id = item.box.chart
    if (id && !rest.some((i) => i.box.chart === id)) {
      if (!rest.some((i) => i.box.chart))
        rest = rest.map((i) =>
          i.kind === 'filters' && !i.box.dataset
            ? { ...i, box: { ...i.box, dataset: charts[id].dataset } }
            : i,
        )
      if (rest.some((i) => i.box.scope?.includes(id) && i.box.scope.length === 1))
        return report('이 차트만 참조하는 필터의 적용 범위를 먼저 바꿔 주세요.')
      rest = rest.map((i) =>
        i.box.scope?.includes(id)
          ? { ...i, box: { ...i.box, scope: i.box.scope.filter((v) => v !== id) } }
          : i,
      )
    }
    commit({ ...draft, items: rest })
    select('')
  }
  function layer(front: boolean) {
    if (!item) return
    const levels = items.map((i) => i.box.z ?? (i.kind === 'filters' || i.kind === 'datePicker' ? 2 : 0))
    patch(item, { z: front ? Math.max(...levels, 2) + 1 : Math.min(...levels, 0) - 1 })
  }
  async function request(preview = false) {
    if (busy) return
    const c = item?.box.chart ? charts[item.box.chart] : null
    if (preview && !c) return
    wait(true)
    report('')
    try {
      const body = serialize(s, draft)
      const response = await fetch('/api/v1/' + (preview ? 'validate' : 'batch'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: body.revision,
          operations: operations(s,body),
          preview: preview ? { ...sel, dashboard: d.id, charts: [c!.id] } : undefined,
        }),
      })
      const json = await response.json()
      if (response.status === 409)
        throw Error(
          '외부에서 설정이 변경되었습니다. 초안을 유지했습니다. 변경 내용을 확인하고 다시 열어 주세요.',
        )
      if (!response.ok) throw Error(json.error)
      if (preview) {
        setPreviews({ ...previews, [queryKey(c!)]: json[c!.id] })
        return
      }
      window.onbeforeunload = null
      const url = new URL(location.href)
      for (const f of d.filters) {
        const after = body.dashboard.filters?.find((a) => a.id === f.id)
        if (
          !after ||
          after.field !== f.field ||
          JSON.stringify(after.default || []) !== JSON.stringify(f.default || [])
        )
          url.searchParams.delete(f.id)
      }
      location.replace(url)
    } catch (e) {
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
    function onKey(e: KeyboardEvent) {
      if (busy || gesture.current || (e.target as HTMLElement).matches('input,textarea,select')) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && k === 'z') step(e.shiftKey)
      else if (mod && k === 'y') step(true)
      else if (mod && k === 's') {
        if (dirty) void request()
      } else if (k === 'escape') select('')
      else if (item && mod && k === 'd' && item.kind !== 'datePicker') add(copyItem(draft, item, s))
      else if (item && (k === 'delete' || k === 'backspace')) remove()
      else if (item && k.startsWith('arrow')) {
        const n = e.shiftKey ? 10 : 1
        patch(
          item,
          move(
            item.box,
            k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0,
            k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0,
            '',
            d.canvas,
          ),
        )
      } else return
      e.preventDefault()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
  function start(e: PointerEvent<HTMLElement>, i: Item) {
    if (busy || e.button !== 0 || !e.isPrimary) return
    e.stopPropagation()
    e.preventDefault()
    stage.current?.focus({ preventScroll: true })
    select(i.key)
    e.currentTarget.setPointerCapture(e.pointerId)
    gesture.current = {
      item: i,
      x: e.clientX,
      y: e.clientY,
      corner: (e.target as HTMLElement).dataset.corner || '',
      target: e.currentTarget,
    }
  }
  function drag(e: PointerEvent) {
    const g = gesture.current
    if (!g || !e.isPrimary) return
    g.box = move(
      g.item.box,
      Math.round((e.clientX - g.x) / scale),
      Math.round((e.clientY - g.y) / scale),
      g.corner,
      d.canvas,
    )
    for (const [k, v] of Object.entries(place(g.box)))
      if (k !== 'zIndex') g.target.style.setProperty(k, v + 'px')
  }
  function finish(cancel = false) {
    const g = gesture.current
    gesture.current = null
    if (!g?.box) return
    if (cancel) {
      for (const [k, v] of Object.entries(place(g.item.box)))
        if (k !== 'zIndex') g.target.style.setProperty(k, v + 'px')
    } else if (JSON.stringify(g.box) !== JSON.stringify(g.item.box)) patch(g.item, g.box)
  }
  const c = item?.box.chart ? charts[item.box.chart] : null
  const kinds: Record<string, string> = {
    scorecard: '스코어카드',
    line: '선 그래프',
    bar: '막대그래프',
    table: '표',
    pivot: '피벗 표',
    texts: '텍스트',
    filters: '필터',
  }
  return (
    <div className="studio">
      <header>
        <b>
          <i>F</i> flooks
        </b>
        <span>{d.title}</span>
        <small>{dirty ? '저장 전' : '편집 모드'}</small>
        <nav>
          <button disabled={!history.past.length} onClick={() => step()}>
            ↶ 실행 취소
          </button>
          <button disabled={!history.future.length} onClick={() => step(true)}>
            ↷ 다시 실행
          </button>
          <button onClick={() => toggle(!fit)}>
            {fit ? '원본 크기' : '너비 맞춤'} · {Math.round(scale * 100)}%
          </button>
          <button
            disabled={busy}
            onClick={() => {
              if (!dirty || confirm('저장하지 않은 변경을 버릴까요?')) close()
            }}
          >
            취소
          </button>
          <button className="primary" disabled={!dirty || busy} onClick={() => request()}>
            저장
          </button>
        </nav>
      </header>
      <div
        className="workspace"
        tabIndex={-1}
        ref={stage}
        onPointerDown={() => select('')}
        onPointerMove={drag}
        onPointerUp={() => finish()}
        onPointerCancel={() => finish(true)}
      >
        <main style={{ width: d.canvas.width * scale, height: d.canvas.height * scale }}>
          <article style={{ ...d.canvas, transform: 'scale(' + scale + ')' }}>
            {(['texts', 'datePicker', 'filters', 'panels'] as const).flatMap((kind) =>
              items
                .filter((i) => i.kind === kind)
                .map((i) => {
                  const b = i.box,
                    a = b.chart ? charts[b.chart] : null
                  return (
                    <div
                      className={'object ' + kind}
                      key={i.key}
                      data-active={selected === i.key}
                      aria-label={label(i)}
                      style={place(b)}
                      onPointerDown={(e) => start(e, i)}
                    >
                      <section inert>
                        {a ? (
                          <Preview
                            chart={a}
                            session={s}
                            width={b.width}
                            height={b.height}
                            result={result(a)}
                          />
                        ) : kind === 'texts' ? (
                          <strong style={{ color: b.color, fontSize: b.size }}>{b.text}</strong>
                        ) : kind === 'filters' ? (
                          <div className="control">
                            {label(i)}　{sel.filters[b.id!]?.join(', ')} ▾
                          </div>
                        ) : (
                          <div className="picker">
                            {selection.dateRange.start}　–　{selection.dateRange.end}　적용
                          </div>
                        )}
                      </section>
                      {selected === i.key &&
                        ['nw', 'ne', 'sw', 'se'].map((k) => (
                          <i key={k} data-corner={k} style={{ cursor: k + '-resize' }} />
                        ))}
                    </div>
                  )
                }),
            )}
          </article>
        </main>
      </div>
      <div className="inspector">
        {message && (
          <div role="alert" className="notice">
            {message}
          </div>
        )}
        <fieldset disabled={busy}>
          <div className="tools">
            <select
              aria-label="요소 추가"
              value=""
              onChange={(e) => {
                try {
                  add(createItem(e.target.value, draft, s))
                } catch (e) {
                  report((e as Error).message)
                }
              }}
            >
              <option value="" disabled>
                ＋ 요소 추가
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
              onChange={(e) => select(e.target.value)}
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
          {!item ? (
            <div className="guide">
              <h2>캔버스 편집</h2>보고서에서 요소를 선택하거나 위 목록에서 원하는 배치를 찾으세요.
              <p>드래그로 이동하고 모서리로 크기를 조절할 수 있습니다.</p>방향키　1 px 이동
              <br />
              Shift + 방향키　10 px 이동
              <br />⌘ / Ctrl + D　복제
              <br />⌘ / Ctrl + Z　실행 취소
            </div>
          ) : (
            <>
              <h2>{kinds[c?.type || item.kind] || '조회 기간'}</h2>
              <div className="actions">
                <button
                  disabled={item.kind === 'datePicker'}
                  onClick={() => add(copyItem(draft, item, s))}
                >
                  복제
                </button>
                <button onClick={() => layer(true)}>맨 앞</button>
                <button onClick={() => layer(false)}>맨 뒤</button>
                <button disabled={item.kind === 'datePicker'} onClick={remove}>
                  삭제
                </button>
              </div>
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
              {c && (
                <button className="preview" onClick={() => request(true)}>
                  {busy ? '처리 중…' : '데이터 미리보기'}
                </button>
              )}
              <Properties
                key={item.key}
                {...{ item, draft, session: s }}
                patch={(v) => patch(item, v)}
                chart={(v) => commit({ ...draft, charts: { ...charts, [v.id]: v } })}
              />
            </>
          )}
        </fieldset>
      </div>
    </div>
  )
}
