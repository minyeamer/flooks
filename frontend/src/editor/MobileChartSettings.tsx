import type { Definition, MobileCell } from '../types'
import { firstWidth } from '../components/mobileAppearance'
import { useRef, type PointerEvent } from 'react'

type Size = { widthPercent: number; height: number }
export function dimensions(row: MobileCell[], cell: MobileCell, height: number) {
  const left = firstWidth(row)
  return {
    widthPercent: row[0] === cell ? left : 100 - left,
    height: cell.height ?? height,
  }
}

export function resizeRow(row: MobileCell[], ref: string, patch: Partial<MobileCell>) {
  const cell = row.find((c) => c.ref === ref)!
  Object.assign(cell, patch)
  if ('widthPercent' in patch && row.length === 2) {
    row.find((c) => c !== cell)!.widthPercent = patch.widthPercent
      ? 100 - patch.widthPercent
      : undefined
  }
}

export function ResizeCorner({
  row,
  cell,
  height,
  update,
}: {
  row: MobileCell[]
  cell: MobileCell
  height: number
  update: (size?: Size, save?: boolean) => void
}) {
  const start = useRef<{ x: number; y: number; span: number; size: Size } | undefined>(
    undefined,
  )
  const right = row[1] === cell
  function move(e: PointerEvent, save = false) {
    const d = start.current
    if (!d) return
    const dx = (e.clientX - d.x) * (right ? -1 : 1)
    const dy = e.clientY - d.y
    if (save) start.current = undefined
    if (!dx && !dy) return update()
    update(
      {
        widthPercent: Math.max(
          25,
          Math.min(
            row.length === 2 ? 75 : 100,
            Math.round(d.size.widthPercent + (dx * 100) / d.span),
          ),
        ),
        height: Math.max(44, Math.min(1200, Math.round(d.size.height + dy))),
      },
      save,
    )
  }
  return (
    <span
      className="mobileCorner"
      data-right={right}
      aria-hidden="true"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.preventDefault()
        const line = e.currentTarget.closest<HTMLElement>('.mobileLine')!
        start.current = {
          x: e.clientX,
          y: e.clientY,
          span:
            line.clientWidth -
            (row.length === 2 ? parseFloat(getComputedStyle(line).columnGap) : 0),
          size: dimensions(row, cell, height),
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.isPrimary) move(e)
      }}
      onPointerUp={(e) => {
        if (e.isPrimary) move(e, true)
      }}
      onLostPointerCapture={() => {
        if (start.current) {
          start.current = undefined
          update()
        }
      }}
    >
      {right ? '↙' : '↘'}
    </span>
  )
}

export function MobileChartSettings({
  cell,
  row,
  chart,
  label,
  height,
  update,
  close,
}: {
  cell: MobileCell
  row: MobileCell[]
  chart: Definition
  label: string
  height: number
  update: (patch: Partial<MobileCell>) => void
  close: () => void
}) {
  const size = dimensions(row, cell, height)
  const card = chart.type === 'scorecard'
  const table = ['table', 'pivot'].includes(chart.type)
  const style = cell.style || {}
  function setStyle(key: keyof typeof style, value?: number | string) {
    const next = { ...style }
    if (value === undefined) delete next[key]
    else Object.assign(next, { [key]: value })
    update({ style: Object.keys(next).length ? next : undefined })
  }
  function numeric(
    name: string,
    value: number,
    min: number,
    max: number,
    save: (n: number) => void,
  ) {
    return (
      <label>
        {name}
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
            if (!input.value || !input.validity.valid) input.value = String(value)
            else if (+input.value !== value) save(+input.value)
          }}
        />
      </label>
    )
  }
  function field(key: keyof typeof style, name: string, fallback: number | string) {
    const value = style[key] ?? chart.style?.[key] ?? fallback
    return (
      <div className="styleField">
        {typeof fallback === 'number' ? (
          numeric(
            name,
            key === 'padding' ? Number(value) : Number(value) || fallback,
            key === 'padding' ? 0 : 8,
            key === 'padding' ? 64 : 96,
            (v) => setStyle(key, v),
          )
        ) : (
          <label>
            {name}
            <input
              type="color"
              value={String(value || fallback)}
              onChange={(e) => setStyle(key, e.target.value)}
            />
          </label>
        )}
        <button
          disabled={style[key] == null}
          aria-label={name + ' 초기화'}
          onClick={() => setStyle(key)}
        >
          초기화
        </button>
      </div>
    )
  }
  return (
    <div className="mobileSettings">
      <div className="layoutTools">
        <b>모바일 차트 · {label}</b>
        <button onClick={close}>배치 목록</button>
      </div>
      <label>
        차트 제목
        <input
          maxLength={100}
          placeholder={label}
          value={cell.chartTitle ?? ''}
          onChange={(e) => update({ chartTitle: e.target.value || undefined })}
        />
      </label>
      <div className="geometry">
        {numeric(
          '너비 (%)',
          size.widthPercent,
          25,
          row.length === 2 ? 75 : 100,
          (widthPercent) => update({ widthPercent }),
        )}
        {numeric('높이 (px)', size.height, 44, 1200, (height) => update({ height }))}
      </div>
      <p>
        모서리를 끌어 크기를 조절하세요. 두 열은 남은 너비를 나눠 씁니다. 좁은 화면에서는 한
        열로 표시됩니다.
      </p>
      {field('titleSize', table ? '헤더 크기' : '제목 크기', card ? 14 : table ? 14 : 17)}
      {(card || table) && field('valueSize', card ? '숫자 크기' : '본문 크기', card ? 28 : 14)}
      {card && field('comparisonSize', '비교 크기', 13)}
      {field('padding', '안쪽 여백', card ? 10 : 0)}
      {field('color', '글자색', '#353943')}
      {field('background', '배경색', card ? '#eceff8' : '#ffffff')}
      <button
        onClick={() =>
          update({
            widthPercent: undefined,
            height: undefined,
            chartTitle: undefined,
            style: undefined,
          })
        }
      >
        모바일 차트 설정 초기화
      </button>
    </div>
  )
}
