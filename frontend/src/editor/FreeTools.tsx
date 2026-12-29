import type { MobileLayout } from '../types'
import type { Draft, Item } from './model'
import { cells } from './freeLayout'

export function FreeTools({
  layout,
  draft,
  commit,
  label,
  select,
}: {
  layout: MobileLayout
  draft: Draft
  commit: (d: Draft) => void
  label: (i: Item) => string
  select: (keys: string[]) => void
}) {
  const canvas = layout.canvas!
  const placed = cells(layout)
  const available = draft.items.filter((i) => !placed.some((c) => c.ref === i.key))
  function place(i: Item) {
    const next = structuredClone(layout)
    if (!next.sections.length) next.sections.push({ title: '', rows: [] })
    next.sections.at(-1)!.rows.push([
      {
        ref: i.key,
        frame: {
          x: 12,
          y: 12,
          width: Math.min(canvas.width - 24, i.box.width),
          height: Math.min(canvas.height - 12, i.box.height),
        },
      },
    ])
    commit({ ...draft, mobileLayout: next })
    select([i.key])
  }
  return (
    <>
      <h2>모바일 자유 배치</h2>
      <p>
        위치·크기·제목·개별 서식은 모바일 전용입니다. 원본 데이터 설정, 필터와 공통 프리셋은 두
        화면에서 공유합니다.
      </p>
      <div className="tools">
        {(['width', 'height'] as const).map((k) => {
          const min = Math.max(
            k === 'width' ? 280 : 120,
            ...placed.map(({ frame: f }) =>
              k === 'width' ? f!.x + f!.width : f!.y + f!.height,
            ),
          )
          return (
            <label key={k}>
              {k === 'width' ? '캔버스 너비' : '캔버스 높이'}
              <input
                type="number"
                key={canvas[k]}
                min={min}
                max={k === 'width' ? 1024 : 100000}
                defaultValue={canvas[k]}
                onBlur={(e) => {
                  const input = e.currentTarget
                  if (!input.value || !input.validity.valid) input.value = String(canvas[k])
                  else if (+input.value !== canvas[k])
                    commit({
                      ...draft,
                      mobileLayout: { ...layout, canvas: { ...canvas, [k]: +input.value } },
                    })
                }}
              />
            </label>
          )
        })}
      </div>
      {available.length > 0 && (
        <select
          aria-label="미배치 요소"
          value=""
          onChange={(e) => place(available.find((i) => i.key === e.target.value)!)}
        >
          <option value="" disabled>
            ＋ 미배치 요소 ({available.length})
          </option>
          {available.map((i) => (
            <option key={i.key} value={i.key}>
              {label(i)}
            </option>
          ))}
        </select>
      )}
    </>
  )
}
