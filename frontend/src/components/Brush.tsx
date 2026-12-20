import { createContext, useLayoutEffect, useRef, useState } from 'react'
import type { ECharts } from 'echarts/core'
import { axisSlice, nearest, type Interval } from '../utils/brush'
import './brush.css'

export const BrushContext = createContext<{
  interval?: Interval
  dates: boolean
  apply: (id: string, labels: string[]) => void
} | null>(null)

export type Axis = { labels: string[]; selected?: Interval; apply: (values: string[]) => void }

export function RangeButton({ axis, title }: { axis: Axis; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (open) dialog.current?.showModal()
  }, [open])
  const [from, start] = useState(0)
  const [to, end] = useState(0)
  const { labels, selected } = axis
  return (
    <>
      <button
        type="button"
        className="rangeButton"
        aria-label={title + ' 구간 선택'}
        onClick={() => {
          const a = labels.indexOf(selected?.start ?? '')
          const b = labels.indexOf(selected?.end ?? '')
          start(a < 0 ? 0 : a)
          end(b < 0 ? labels.length - 1 : b)
          setOpen(true)
        }}
      >
        구간 선택
      </button>
      {open && (
        <dialog
          onClose={() => setOpen(false)}
          className="explore rangeDialog"
          ref={dialog}
          aria-label="구간 선택"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              dialog.current?.close()
              axis.apply(axisSlice(labels, from, to))
            }}
          >
            <h2>{title}</h2>
            <p>시작과 끝을 포함한 구간으로 다른 차트를 필터링합니다.</p>
            <label>
              시작
              <select value={from} onChange={(e) => start(+e.target.value)}>
                {labels.map((v, i) => (
                  <option key={i} value={i}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              끝
              <select value={to} onChange={(e) => end(+e.target.value)}>
                {labels.map((v, i) => (
                  <option key={i} value={i}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div className="rangeActions">
              <button type="button" onClick={() => dialog.current?.close()}>
                취소
              </button>
              <button className="primary">구간 적용</button>
            </div>
          </form>
        </dialog>
      )}
    </>
  )
}

// ECharts의 실제 축 좌표를 사용한다. 캔버스의 CSS 배율은 화면 좌표 변환에만 적용한다.
export function bindBrush(chart: ECharts, axis: Axis, shade: HTMLDivElement) {
  const el = chart.getDom()
  const positions = axis.labels.map((_, i) =>
    Number(chart.convertToPixel({ xAxisIndex: 0 }, i)),
  )
  const index = (e: PointerEvent) => {
    const rect = el.getBoundingClientRect()
    return nearest(positions, ((e.clientX - rect.left) * chart.getWidth()) / rect.width)
  }
  const paint = (a: number, b: number) => {
    const spacing = Math.abs(positions[1] - positions[0]) || 8
    const left = Math.max(0, Math.min(positions[a], positions[b]) - spacing / 2)
    const right = Math.min(chart.getWidth(), Math.max(positions[a], positions[b]) + spacing / 2)
    shade.hidden = false
    shade.style.left = left + 'px'
    shade.style.width = right - left + 'px'
    const label = shade.querySelector('span')!
    label.textContent = axis.labels[Math.min(a, b)] + ' – ' + axis.labels[Math.max(a, b)]
    label.hidden = !dragging
    if (dragging) {
      const width = Math.min(label.offsetWidth, chart.getWidth())
      label.style.left =
        Math.max(-left, Math.min((right - left - width) / 2, chart.getWidth() - left - width)) +
        'px'
    }
  }
  function restore() {
    const a = axis.labels.indexOf(axis.selected?.start ?? '')
    const b = axis.labels.indexOf(axis.selected?.end ?? '')
    if (a >= 0 && b >= 0) paint(a, b)
    else shade.hidden = true
  }
  let origin: PointerEvent | undefined
  let dragging = false
  let block = false
  restore()
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return
    block = false
    const r = el.getBoundingClientRect()
    if (
      !chart.containPixel({ gridIndex: 0 }, [
        ((e.clientX - r.left) * chart.getWidth()) / r.width,
        ((e.clientY - r.top) * chart.getHeight()) / r.height,
      ])
    )
      return
    origin = e
  }
  function move(e: PointerEvent) {
    if (!origin || e.pointerId !== origin.pointerId) return
    if (!dragging && Math.abs(e.clientX - origin.clientX) < 6) return
    if (!dragging) {
      chart.dispatchAction({ type: 'hideTip' })
      el.style.pointerEvents = 'none'
    }
    dragging = true
    block = true
    paint(index(origin), index(e))
  }
  function cancel() {
    if (!origin) return
    origin = undefined
    dragging = false
    el.style.pointerEvents = ''
    restore()
  }
  function up(e: PointerEvent) {
    if (!origin || origin.pointerId !== e.pointerId) return
    move(e)
    const values = dragging ? axisSlice(axis.labels, index(origin), index(e)) : null
    cancel()
    if (values) axis.apply(values)
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape' && origin) {
      block = true
      cancel()
    }
  }
  const controller = new AbortController()
  const options = { signal: controller.signal, capture: true }
  el.addEventListener('pointerdown', down, options)
  window.addEventListener('pointermove', move, options)
  window.addEventListener('pointerup', up, options)
  window.addEventListener('pointercancel', cancel, options)
  window.addEventListener('blur', cancel, options)
  window.addEventListener('keydown', key, options)
  el.addEventListener(
    'click',
    (e) => {
      if (block) e.stopImmediatePropagation()
    },
    options,
  )
  return {
    blocked: () => block,
    dispose: () => {
      controller.abort()
      el.style.pointerEvents = ''
      shade.hidden = true
    },
  }
}
