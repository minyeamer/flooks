import { MobileChartSettings, ResizeCorner, resizeRow } from './MobileChartSettings'
import { resolvedChart } from '../utils/chart'
import { useRef, useState, type ReactNode, type DragEvent } from 'react'
import type { MobileCell, MobileLayout } from '../types'
import MobileCanvas from '../components/MobileCanvas'
import { autoLayout, moveCell, detach } from './layout'
import type { Draft, Item } from './model'
import './mobileEditor.css'

export default function MobileEditor({
  draft,
  boardId,
  afterRow,
  commit,
  label,
  render,
  message,
  busy,
  background,
}: {
  boardId: string
  afterRow: (refs: string[]) => ReactNode
  draft: Draft
  commit: (draft: Draft) => void
  label: (item: Item) => string
  render: (item: Item, height: number, width: number) => ReactNode
  message: string
  busy: boolean
  background: string
}) {
  const [width, size] = useState(390)
  const [landscape, rotate] = useState(false)
  const [preview, show] = useState(false)
  const [destination, choose] = useState(0)
  const w = landscape ? Math.min(1024, Math.round(width * 2.16)) : width
  const layout = draft.mobileLayout ?? autoLayout(draft, boardId)
  const inspector = useRef<HTMLDivElement>(null)
  const [selected, select] = useState<string>()
  const [dragSize, resize] = useState<{ widthPercent: number; height: number }>()
  const sections = layout.sections
  function findRow(l: MobileLayout) {
    return l.sections.flatMap((s) => s.rows).find((row) => row.some((c) => c.ref === selected))
  }
  const row = findRow(layout)
  const cell = row?.find((c) => c.ref === selected)
  const canvas = dragSize && cell ? structuredClone(layout) : layout
  if (dragSize && cell) resizeRow(findRow(canvas)!, cell.ref, dragSize)
  function update(patch: Partial<MobileCell>) {
    if (cell) change((l) => resizeRow(findRow(l)!, cell.ref, patch))
  }
  function focusChart(key?: string) {
    select(key)
    resize(undefined)
    inspector.current?.scrollTo(0, 0)
  }
  const items = new Map(draft.items.map((i) => [i.key, i]))
  const active = cell && items.get(cell.ref)
  const placed = new Set(sections.flatMap((s) => s.rows.flat().map((c) => c.ref)))
  const available = draft.items.filter((i) => !placed.has(i.key))
  const dest = Math.min(destination, sections.length - 1)
  function change(fn: (l: MobileLayout) => void) {
    const next = structuredClone(layout)
    fn(next)
    commit({ ...draft, mobileLayout: next })
  }
  function drop(si: number, ri: number, join = false) {
    return {
      onDragOver: (e: DragEvent) => e.preventDefault(),
      onDrop: (e: DragEvent) => {
        e.preventDefault()
        e.stopPropagation()
        const ref = e.dataTransfer.getData('text/plain')
        if (items.has(ref)) change((l) => moveCell(l, ref, si, ri, join))
      },
    }
  }
  function drag(key: string) {
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => e.dataTransfer.setData('text/plain', key),
    }
  }
  function defaultHeight(i: Item) {
    if (!i.box.chart) return 44
    const type = draft.charts[i.box.chart].type
    return (
      i.box.mobile?.height ??
      (type === 'scorecard' ? 104 : type === 'table' || type === 'pivot' ? 420 : 288)
    )
  }
  function number(value: number, min: number, max: number, update: (v: number) => void) {
    return (
      <input
        key={value}
        type="number"
        min={min}
        max={max}
        defaultValue={value}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          const input = e.currentTarget
          if (!input.validity.valid || !input.value) input.value = String(value)
          else if (+input.value !== value) update(+input.value)
        }}
      />
    )
  }
  function moveRow(si: number, ri: number, delta: number) {
    change((l) => {
      const rows = l.sections[si].rows
      const [row] = rows.splice(ri, 1)
      if (ri + delta < 0) l.sections[si - 1].rows.push(row)
      else if (ri + delta > rows.length) l.sections[si + 1].rows.unshift(row)
      else rows.splice(ri + delta, 0, row)
    })
  }
  return (
    <>
      <div className="workspace mobileWorkspace" data-preview={preview}>
        <article className="mobileGrid" style={{ background, width: w, margin: '16px auto' }}>
          <MobileCanvas
            layout={canvas}
            afterRow={afterRow}
            render={(c) => {
              const i = items.get(c.ref)!
              if (!i.box.chart) return render(i, c.height ?? 44, w)
              const type = draft.charts[i.box.chart].type
              const height = c.height ?? defaultHeight(i)
              return (
                <section
                  data-card={type === 'scorecard'}
                  style={{ height }}
                  data-selected={!preview && selected === c.ref}
                >
                  {render(i, height, w)}
                  {!preview && (
                    <button
                      className="selectChart"
                      disabled={busy}
                      onClick={() => focusChart(c.ref)}
                      aria-label={label(i) + ' 모바일 속성'}
                      aria-pressed={selected === c.ref}
                    />
                  )}
                  {!preview && selected === c.ref && !busy && (
                    <ResizeCorner
                      row={findRow(canvas)!}
                      cell={c}
                      height={height}
                      update={(size, save) => {
                        resize(save ? undefined : size)
                        if (save && size) update(size)
                      }}
                    />
                  )}
                </section>
              )
            }}
          />
        </article>
      </div>
      <div ref={inspector} className="inspector mobileInspector">
        {message && (
          <div role="alert" className="notice">
            {message}
          </div>
        )}
        {!preview && row && cell && active?.box.chart && (
          <fieldset disabled={busy}>
            <MobileChartSettings
              key={cell.ref}
              cell={cell}
              row={row}
              chart={resolvedChart(draft.charts[active.box.chart], draft.presets)}
              height={defaultHeight(active)}
              label={label(active)}
              update={update}
              close={() => focusChart()}
            />
          </fieldset>
        )}
        <fieldset disabled={busy} hidden={!preview && !!active?.box.chart}>
          <h2>모바일 배치 · {draft.mobileLayout ? '직접 구성' : '자동'}</h2>
          <div className="layoutTools">
            {[360, 390, 768].map((n) => (
              <button key={n} aria-pressed={width === n} onClick={() => size(n)}>
                {n}
              </button>
            ))}
            <button aria-pressed={landscape} onClick={() => rotate(!landscape)}>
              가로 회전
            </button>
            <button className="primary" onClick={() => show(!preview)}>
              {preview ? '편집으로' : '조회 미리보기'}
            </button>
          </div>
          <div className="layoutTools">
            <label>너비 {number(width, 280, 1024, size)}</label>
            <label>간격 {number(layout.gap, 0, 32, (v) => change((l) => (l.gap = v)))}</label>
          </div>
          {!preview && (
            <>
              <div className="layoutTools">
                <button
                  onClick={() => commit({ ...draft, mobileLayout: undefined })}
                  disabled={!draft.mobileLayout}
                >
                  자동 배치로 초기화
                </button>
                <button onClick={() => change((l) => (l.sections = [{ title: '', rows: [] }]))}>
                  빈 배치로 시작
                </button>
                <button
                  onClick={() => change((l) => l.sections.push({ title: '새 섹션', rows: [] }))}
                >
                  + 섹션
                </button>
              </div>
              <p>
                요소를 행 위로 끌거나 이동 버튼을 사용하세요. 빼낸 요소는 미배치 목록에
                남습니다.
              </p>
              <details open={available.length > 0}>
                <summary>미배치 · {available.length}</summary>
                {sections.length > 0 && (
                  <label>
                    추가 위치
                    <select value={dest} onChange={(e) => choose(+e.target.value)}>
                      {sections.map((s, n) => (
                        <option key={n} value={n}>
                          {n + 1}. {s.title || '제목 없음'}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {available.map((i) => (
                  <button
                    key={i.key}
                    {...drag(i.key)}
                    onClick={() =>
                      change((l) => {
                        if (dest < 0) l.sections.push({ title: '', rows: [] })
                        l.sections[Math.max(0, dest)].rows.push([{ ref: i.key }])
                      })
                    }
                  >
                    + {label(i)}
                  </button>
                ))}
              </details>
              {sections.map((s, si) => {
                const edit = (fn: (section: MobileLayout['sections'][number]) => void) =>
                  change((l) => fn(l.sections[si]))
                return (
                  <div key={si} className="layoutGroup">
                    <div className="layoutTools">
                      <b>섹션 {si + 1}</b>
                      <button
                        disabled={!si}
                        onClick={() =>
                          change((l) =>
                            l.sections.splice(si - 1, 0, ...l.sections.splice(si, 1)),
                          )
                        }
                      >
                        섹션 ↑
                      </button>
                      <button
                        disabled={si === sections.length - 1}
                        onClick={() =>
                          change((l) =>
                            l.sections.splice(si + 1, 0, ...l.sections.splice(si, 1)),
                          )
                        }
                      >
                        섹션 ↓
                      </button>
                      <button onClick={() => change((l) => l.sections.splice(si, 1))}>
                        섹션 빼기
                      </button>
                    </div>
                    <input
                      aria-label="섹션 제목"
                      maxLength={100}
                      placeholder="섹션 제목"
                      value={s.title}
                      onChange={(e) => edit((v) => (v.title = e.target.value))}
                    />
                    <label>
                      <input
                        type="checkbox"
                        checked={!!s.collapsed}
                        onChange={() => edit((v) => (v.collapsed = !s.collapsed))}
                      />{' '}
                      기본 접힘
                    </label>
                    {s.rows.map((row, ri) => {
                      const up = !!si || !!ri,
                        down = si < sections.length - 1 || ri < s.rows.length - 1
                      return (
                        <div
                          key={row[0].ref}
                          className="layoutRow"
                          {...drop(si, ri)}
                          onKeyDown={(e) => {
                            if (!e.altKey) return
                            if (e.key === 'ArrowUp' && up) moveRow(si, ri, -1)
                            else if (e.key === 'ArrowDown' && down) moveRow(si, ri, 1)
                            else return
                            e.preventDefault()
                          }}
                        >
                          <div className="layoutTools">
                            <b>{ri + 1}행</b>
                            <button
                              disabled={!up}
                              aria-label="행 위로"
                              onClick={() => moveRow(si, ri, -1)}
                            >
                              ↑
                            </button>
                            <button
                              disabled={!down}
                              aria-label="행 아래로"
                              onClick={() => moveRow(si, ri, 1)}
                            >
                              ↓
                            </button>
                            {row.length === 2 ? (
                              <>
                                <button onClick={() => edit((v) => v.rows[ri].reverse())}>
                                  좌우 교환
                                </button>
                                <button
                                  onClick={() =>
                                    edit((v) => v.rows.splice(ri + 1, 0, v.rows[ri].splice(1)))
                                  }
                                >
                                  행 분리
                                </button>
                              </>
                            ) : (
                              <button
                                disabled={!available.length && s.rows[ri + 1]?.length !== 1}
                                {...drop(si, ri, true)}
                                onClick={() => {
                                  if (s.rows[ri + 1]?.length === 1)
                                    change((l) =>
                                      moveCell(l, s.rows[ri + 1][0].ref, si, ri, true),
                                    )
                                  else if (available.length)
                                    change((l) => moveCell(l, available[0].key, si, ri, true))
                                }}
                              >
                                {s.rows[ri + 1]?.length === 1
                                  ? '다음 행 합치기'
                                  : available.length
                                    ? '+ ' + label(available[0])
                                    : '옆에 놓기'}
                              </button>
                            )}
                          </div>
                          {row.map((c, ci) => {
                            const i = items.get(c.ref)!
                            return (
                              <div key={c.ref} className="layoutItem">
                                <div className="layoutTools">
                                  <b {...drag(c.ref)}>⠿ {label(i)}</b>
                                  {i.box.chart && (
                                    <button onClick={() => focusChart(c.ref)}>속성</button>
                                  )}
                                  <button
                                    onClick={() => change((l) => detach(l, new Set([c.ref])))}
                                  >
                                    빼기
                                  </button>
                                </div>
                                <div className="layoutTools">
                                  <label>
                                    높이{' '}
                                    {number(c.height ?? defaultHeight(i), 44, 1200, (v) =>
                                      edit((a) => (a.rows[ri][ci].height = v)),
                                    )}
                                  </label>
                                  <input
                                    aria-label="모바일 제목"
                                    placeholder="모바일 전용 제목"
                                    maxLength={100}
                                    value={c.title ?? ''}
                                    onChange={(e) =>
                                      edit((a) => (a.rows[ri][ci].title = e.target.value))
                                    }
                                  />
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )
                    })}
                    <div className="layoutDrop" {...drop(si, s.rows.length)}>
                      여기에 놓아 마지막 행 추가
                    </div>
                  </div>
                )
              })}
            </>
          )}
        </fieldset>
      </div>
    </>
  )
}
