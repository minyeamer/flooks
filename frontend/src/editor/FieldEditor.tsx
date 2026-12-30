import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Dataset, Definition } from '../types'
import { allowedMetrics, type Mapping, type Restrictions } from './gallery'
import { applyFields, describe, editFields, slots, type Source, type Target } from './fieldEdit'
import './fieldEditor.css'

type Props = {
  d: Dataset
  value: Mapping
  current?: Definition
  limits?: Restrictions
  change: (m: Mapping) => void
  draft?: boolean
  dragging?: (active: boolean) => void
}

export function FieldEditor({
  d,
  value,
  current,
  limits,
  change,
  draft = false,
  dragging,
}: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [query, search] = useState('')
  const [menu, open] = useState('')
  const mapping = JSON.stringify(value)
  const [message, report] = useState<{ mapping: string; text: string }>()
  const notice = message?.mapping === mapping ? message.text : ''
  const [hover, point] = useState<Target>()
  const [drag, setDrag] = useState<Source>()
  const cancel = useRef<() => void>(() => {})
  const groups = slots(value)
  const metrics = allowedMetrics(value.type, d, current, limits)
  const label = (id: string) => d.dimensions[id]?.label || d.metrics[id]?.label || id
  const help = (id: string) =>
    !d.dimensions[id] && !d.metrics[id]
      ? ''
      : describe(d.dimensions[id] || d.metrics[id], !!d.metrics[id])
  const entries = [...Object.keys(d.dimensions), ...Object.keys(d.metrics || {})]
  const matches = entries.filter((id) =>
    [id, label(id), help(id)].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  function edit(source: Source, target: Target) {
    open('')
    try {
      const next = editFields(value, source, target, d, current, limits, draft)
      if (JSON.stringify(next) === mapping) {
        report(undefined)
        return
      }
      const effects = current && !draft ? applyFields(current, next).effects : []
      report(
        effects.length
          ? {
              mapping: JSON.stringify(next),
              text: effects.join(', ') + ' 해제 · 실행 취소로 복원할 수 있습니다.',
            }
          : undefined,
      )
      change(next)
    } catch (e) {
      report({ mapping, text: (e as Error).message })
    }
  }

  useEffect(() => () => cancel.current(), [mapping])
  useEffect(() => {
    if (!menu) return
    function dismiss(e: Event) {
      if (e.target instanceof Element && !root.current?.contains(e.target)) open('')
    }
    document.addEventListener('pointerdown', dismiss, true)
    return () => document.removeEventListener('pointerdown', dismiss, true)
  }, [menu])

  function start(e: PointerEvent<HTMLElement>, source: Source) {
    if (!e.isPrimary || e.button !== 0 || !source.id) return
    cancel.current()
    const handle = e.currentTarget
    const host = root.current!
    const scroll = host.closest<HTMLElement>('dialog,.inspector')
    const { pointerId, clientX, clientY } = e
    let started = false,
      frame = 0,
      x = clientX,
      y = clientY
    const ghost = host.querySelector<HTMLElement>('.fieldGhost')!
    function target(): Target | undefined {
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-slot]')
      if (!el || !host.contains(el)) return
      const slot = el.dataset.slot as Target['slot']
      if (slot === 'remove') return { slot }
      const chips = [...el.querySelectorAll<HTMLElement>('.fieldChip')]
      const index = chips.findIndex((chip) => {
        const r = chip.getBoundingClientRect()
        return y < r.top + r.height / 2
      })
      return { slot, index: index < 0 ? chips.length : index }
    }
    function tick() {
      if (!scroll) return
      const r = scroll.getBoundingClientRect()
      const dy = y < r.top + 38 ? -9 : y > r.bottom - 38 ? 9 : 0
      if (dy && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        scroll.scrollTop += dy
        point(target())
      }
      frame = requestAnimationFrame(tick)
    }
    function move(ev: globalThis.PointerEvent) {
      if (ev.pointerId !== pointerId) return
      x = ev.clientX
      y = ev.clientY
      if (!started) {
        if (Math.hypot(x - clientX, y - clientY) < 5) return
        started = true
        dragging?.(true)
        setDrag(source)
        frame = requestAnimationFrame(tick)
      }
      ghost.style.transform =
        'translate(' + Math.min(innerWidth - 155, x + 12) + 'px,' + (y + 10) + 'px)'
      point(target())
    }
    function stop() {
      cancel.current = () => {}
      cancelAnimationFrame(frame)
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', finish)
      handle.removeEventListener('lostpointercapture', stop)
      handle.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', stop)
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
      if (started) {
        setDrag(undefined)
        point(undefined)
        dragging?.(false)
      }
    }
    function escape(ev: KeyboardEvent) {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        stop()
      }
    }
    function finish(ev: globalThis.PointerEvent) {
      if (ev.pointerId !== pointerId) return
      x = ev.clientX
      y = ev.clientY
      const dest = target()
      stop()
      if (started && dest) edit(source, dest)
    }
    cancel.current = stop
    handle.setPointerCapture(pointerId)
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', finish)
    handle.addEventListener('lostpointercapture', stop)
    handle.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', stop)
  }
  function grip(s: Source) {
    return (
      <span
        className="fieldGrip"
        title={label(s.id) + ' 끌기'}
        aria-hidden="true"
        onPointerDown={(e) => start(e, s)}
      >
        ⠿
      </span>
    )
  }
  function destinations(s: Source) {
    return groups
      .filter((g) => (g.slot === 'metrics') === !!d.metrics[s.id] && g.slot !== s.slot)
      .map((g) => (
        <button key={g.slot} type="button" onClick={() => edit(s, { slot: g.slot })}>
          {g.label}
          {s.slot
            ? g.slot === 'columns'
              ? '로 이동'
              : '으로 이동'
            : g.multi
              ? '에 추가'
              : '에 배치'}
        </button>
      ))
  }
  return (
    <div
      ref={root}
      className="fieldEditor"
      data-dragging={!!drag}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && menu) {
          e.preventDefault()
          open('')
          e.stopPropagation()
        }
        if (
          [
            'ArrowUp',
            'ArrowDown',
            'ArrowLeft',
            'ArrowRight',
            'Delete',
            'Backspace',
            ' ',
          ].includes(e.key)
        )
          e.stopPropagation()
      }}
    >
      <details className="fieldCatalog">
        <summary>
          필드 찾기 <span>{entries.length}개</span>
        </summary>
        <input
          type="search"
          aria-label="필드 검색"
          placeholder="이름, ID, 설명 검색"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            open('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
        />
        <div className="fieldResults">
          {matches.map((id) => (
            <div key={id} data-field={id} data-metric={!!d.metrics[id]}>
              <div className="fieldRow">
                {grip({ id })}
                <button
                  type="button"
                  aria-expanded={menu === id}
                  onClick={() => open(menu === id ? '' : id)}
                >
                  <b>{label(id)}</b> <code>{id}</code>
                  <small>{help(id)}</small>
                </button>
              </div>
              {menu === id && (
                <div className="fieldActions">
                  {destinations({ id })}
                  {d.dimensions[id] &&
                    value.type === 'scorecard' &&
                    '스코어카드는 지표만 사용합니다.'}
                </div>
              )}
            </div>
          ))}
          {!matches.length && <small>검색 결과가 없습니다.</small>}
        </div>
      </details>
      {groups.map(({ slot, label: title, multi }) => {
        const list = value[slot]
        const display = list.length ? list : ['']
        const options = slot === 'metrics' ? metrics : Object.keys(d.dimensions)
        const at = hover?.slot === slot ? hover.index : undefined
        return (
          <div
            key={slot}
            className="fieldSlot"
            data-slot={slot}
            data-metric={slot === 'metrics'}
            data-over={hover?.slot === slot}
          >
            <b>{title}</b>
            {display.map((id, i) => {
              const source = { id, slot, index: i }
              const key = slot + ':' + i
              const expanded = menu === key
              const other = destinations(source)
              const name = label(id)
              const hint =
                current && !draft && id
                  ? applyFields(current, { ...value, [slot]: list.filter((_, j) => i !== j) })
                      .effects
                  : []
              const aria = draft
                ? title + ' ' + (i + 1)
                : slot === 'metrics' && !multi
                  ? value.type === 'line'
                    ? '세로축'
                    : '지표'
                  : multi
                    ? title + ' ' + (i + 1)
                    : title
              return (
                <div
                  key={key}
                  data-field={id}
                  data-before={multi && at === i}
                  data-after={multi && i === list.length - 1 && at === list.length}
                >
                  <div className="fieldChip">
                    {id && grip(source)}
                    <select
                      aria-label={aria}
                      value={options.includes(id) ? id : ''}
                      title={id ? name + ' · ' + id + ' · ' + help(id) : title}
                      onChange={(e) => {
                        const k = e.target.value
                        if (k) edit({ id: k }, { slot, index: i, replace: true })
                        else if (id) edit(source, { slot: 'remove' })
                      }}
                    >
                      <option value="" disabled={slot !== 'columns' || value.type !== 'line'}>
                        {slot === 'columns' && value.type === 'line' ? '없음' : '필드 선택'}
                      </option>
                      {options.map((k) => (
                        <option key={k} value={k}>
                          {label(k)}
                        </option>
                      ))}
                    </select>
                    {id && (
                      <>
                        <button
                          type="button"
                          aria-label={name + ' 필드 작업'}
                          aria-expanded={expanded}
                          onClick={() => open(expanded ? '' : key)}
                        >
                          •••
                        </button>
                        <button
                          type="button"
                          aria-label={name + ' 제거'}
                          title={hint.length ? hint.join(', ') + ' 해제' : '차트에서 제거'}
                          onClick={() => edit(source, { slot: 'remove' })}
                        >
                          ×
                        </button>
                      </>
                    )}
                  </div>
                  {expanded && id && (
                    <div className="fieldActions">
                      <small>
                        {id} · {help(id)}
                      </small>
                      {multi && (
                        <>
                          <button
                            type="button"
                            disabled={i === 0}
                            onClick={() => edit(source, { slot, index: i - 1 })}
                          >
                            위로
                          </button>
                          <button
                            type="button"
                            disabled={i === list.length - 1}
                            onClick={() => edit(source, { slot, index: i + 2 })}
                          >
                            아래로
                          </button>
                        </>
                      )}
                      {other}
                      <button type="button" onClick={() => edit(source, { slot: 'remove' })}>
                        제거
                      </button>
                      {!!hint.length && <small>제거 시 {hint.join(', ')} 해제</small>}
                    </div>
                  )}
                </div>
              )
            })}
            {multi && list.some(Boolean) && options.some((k) => !list.includes(k)) && (
              <div>
                <select
                  aria-label={title + ' 추가'}
                  value=""
                  onChange={(e) => {
                    if (e.target.value) edit({ id: e.target.value }, { slot })
                  }}
                >
                  <option value="" disabled>
                    ＋ {title} 추가
                  </option>
                  {options
                    .filter((k) => !list.includes(k))
                    .map((k) => (
                      <option key={k} value={k}>
                        {label(k)}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>
        )
      })}
      <div data-slot="remove" className="fieldTrash" data-over={hover?.slot === 'remove'}>
        ⌫　여기에 놓아 차트에서 제거
      </div>
      <div className="fieldGhost" hidden={!drag}>
        {drag && label(drag.id)}
      </div>
      {notice && <small role="status">{notice}</small>}
    </div>
  )
}
