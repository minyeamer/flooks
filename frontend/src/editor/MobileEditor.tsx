import { useState, type ReactNode } from 'react'
import { mobileRows } from '../utils/mobile'
import type { MobilePanel } from '../types'
import type { Draft, Item } from './model'

export default function MobileEditor({
  draft,
  commit,
  label,
  render,
  message,
  busy,
  background,
}: {
  draft: Draft
  commit: (draft: Draft) => void
  label: (item: Item) => string
  render: (item: Item, height: number, width: number) => ReactNode
  message: string
  busy: boolean
  background: string
}) {
  const [width, size] = useState(390)
  const items = draft.items.filter((i) => i.kind === 'panels')
  const rows = mobileRows(
    items.map((i) => i.box),
    (b) => draft.charts[b.chart!].type,
  )
  function update(changes: Map<string, MobilePanel | undefined>) {
    commit({
      ...draft,
      items: draft.items.map((i) =>
        changes.has(i.key) ? { ...i, box: { ...i.box, mobile: changes.get(i.key) } } : i,
      ),
    })
  }
  function move(from: number, to: number) {
    const list = rows.slice()
    list.splice(to, 0, ...list.splice(from, 1))
    update(
      new Map(
        list.map(({ index, box }, n) => [items[index].key, { ...box.mobile, order: n + 1 }]),
      ),
    )
  }
  return (
    <>
      <div className="workspace">
        <article className="mobileGrid" style={{ background, width, margin: '18px auto' }}>
          {draft.items
            .filter((i) => i.kind === 'datePicker' || i.kind === 'period')
            .map((i) => (
              <div key={i.key} className="periodButton">
                {label(i)} ▾
              </div>
            ))}
          {draft.items.some((i) => i.kind === 'filters') && (
            <div className="filterToggle">필터 ▾</div>
          )}
          {rows.map(
            ({ index, card, height, hidden }) =>
              !hidden && (
                <section key={items[index].key} data-card={card} style={{ height }} inert>
                  {render(items[index], height, width)}
                </section>
              ),
          )}
          {rows.every((r) => r.hidden) && <p>표시할 차트가 없습니다.</p>}
        </article>
      </div>
      <div className="inspector">
        {message && (
          <div role="alert" className="notice">
            {message}
          </div>
        )}
        <fieldset disabled={busy}>
          <h2>모바일 미리보기</h2>
          <label>
            화면 너비{' '}
            <select value={width} onChange={(e) => size(Number(e.target.value))}>
              {[360, 390, 768, 844].map((w) => (
                <option key={w} value={w}>
                  {w} px
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => update(new Map(items.map((i) => [i.key, undefined])))}>
            자동 배치로 초기화
          </button>
          {rows.map(({ index, box, hidden, height }, n) => {
            const item = items[index]
            const change = (v: MobilePanel) =>
              update(new Map([[item.key, { ...box.mobile, ...v }]]))
            return (
              <div className="mobileRow" key={item.key}>
                <b>
                  {n + 1}. {label(item)}
                </b>
                <button aria-label="위로" disabled={!n} onClick={() => move(n, n - 1)}>
                  ↑
                </button>
                <button
                  aria-label="아래로"
                  disabled={n === rows.length - 1}
                  onClick={() => move(n, n + 1)}
                >
                  ↓
                </button>
                <label>
                  높이{' '}
                  <input
                    type="number"
                    min={80}
                    max={1200}
                    placeholder={String(height)}
                    key={box.mobile?.height ?? 0}
                    defaultValue={box.mobile?.height}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                    }}
                    onBlur={(e) => {
                      const input = e.currentTarget
                      if (!input.validity.valid) {
                        input.value = String(box.mobile?.height ?? '')
                        return
                      }
                      const next = input.value ? Number(input.value) : undefined
                      if (next !== box.mobile?.height) change({ height: next })
                    }}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={hidden}
                    onChange={() => change({ hidden: !hidden })}
                  />{' '}
                  숨김
                </label>
              </div>
            )
          })}
        </fieldset>
      </div>
    </>
  )
}
