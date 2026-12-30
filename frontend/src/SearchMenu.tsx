import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// 기존 폼의 label, 유효성 검사와 변경 처리를 유지한다.
export default function SearchMenu() {
  const [anchor, open] = useState<HTMLSelectElement>()
  useEffect(() => {
    if (!HTMLElement.prototype.showPopover) return
    const activate = (e: MouseEvent | KeyboardEvent) => {
      const el = e.target
      if (
        !(el instanceof HTMLSelectElement) ||
        el.multiple ||
        el.size > 1 ||
        el.matches(':disabled') ||
        e.defaultPrevented
      )
        return
      if (e instanceof KeyboardEvent) {
        if (!['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) return
      } else if (e.button !== 0) return
      e.preventDefault()
      if (e.type === 'mousedown') return
      if (e.type === 'click') el.focus({ preventScroll: true })
      open((current) => (current === el && e.type === 'click' ? undefined : el))
    }
    document.addEventListener('mousedown', activate, true)
    document.addEventListener('click', activate, true)
    document.addEventListener('keydown', activate, true)
    return () => {
      document.removeEventListener('mousedown', activate, true)
      document.removeEventListener('click', activate, true)
      document.removeEventListener('keydown', activate, true)
    }
  }, [])
  return (
    anchor &&
    createPortal(
      <Options anchor={anchor} close={() => open(undefined)} />,
      anchor.closest('dialog') ?? document.body,
    )
  )
}

function Options({ anchor, close }: { anchor: HTMLSelectElement; close: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, search] = useState('')
  const [index, point] = useState(anchor.selectedIndex)
  const label =
    anchor.getAttribute('aria-label') ||
    anchor.labels?.[0]?.firstChild?.textContent?.trim() ||
    '항목'
  const match = query.toLocaleLowerCase().replace(/\s/g, '')
  const list = Array.from(anchor.options).filter(
    (o) =>
      !o.hidden &&
      (o.label + ' ' + o.value).toLocaleLowerCase().replace(/\s/g, '').includes(match),
  )
  const enabled = list.filter((o) => !o.matches(':disabled'))
  const current = enabled.find((o) => o.index === index) ?? enabled[0]
  function dismiss() {
    close()
    anchor.focus({ preventScroll: true })
  }
  function choose(o?: HTMLOptionElement) {
    if (!o || o.matches(':disabled')) return
    dismiss()
    if (o.index === anchor.selectedIndex) return
    anchor.selectedIndex = o.index
    anchor.dispatchEvent(new Event('input', { bubbles: true }))
    anchor.dispatchEvent(new Event('change', { bubbles: true }))
  }
  useLayoutEffect(() => {
    const el = box.current!
    const viewport = window.visualViewport
    function place() {
      const r = anchor.getBoundingClientRect()
      if (!anchor.isConnected || !r.width) {
        close()
        return
      }
      const x = viewport?.offsetLeft ?? 0,
        y = viewport?.offsetTop ?? 0
      const w = viewport?.width ?? innerWidth,
        h = viewport?.height ?? innerHeight
      const width = Math.min(Math.max(r.width, 284), w - 20)
      const above = r.top - y,
        below = y + h - r.bottom
      const flip = below < 260 && above > below
      const height = Math.min(
        360,
        Math.max(155, Math.max(flip ? above : below, 0) - 16),
        h - 20,
      )
      Object.assign(el.style, {
        width: width + 'px',
        maxHeight: height + 'px',
        left: Math.max(x + 10, Math.min(r.left, x + w - width - 10)) + 'px',
      })
      const top = flip ? r.top - el.offsetHeight - 6 : r.bottom + 6
      el.style.top = Math.max(y + 10, Math.min(top, y + h - el.offsetHeight - 10)) + 'px'
    }
    function outside(e: Event) {
      // Let the trigger's click toggle once, even when pointerdown precedes focusin.
      if (e.target instanceof Node && !anchor.contains(e.target) && !el.contains(e.target))
        close()
    }
    el.showPopover()
    place()
    input.current!.focus({ preventScroll: true })
    const observer = new ResizeObserver(place)
    observer.observe(el)
    observer.observe(anchor)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    viewport?.addEventListener('resize', place)
    viewport?.addEventListener('scroll', place)
    return () => {
      observer.disconnect()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      viewport?.removeEventListener('resize', place)
      viewport?.removeEventListener('scroll', place)
    }
  }, [anchor])
  useLayoutEffect(() => {
    box.current?.querySelector('[data-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [current, query])
  return (
    <div
      ref={box}
      className="choiceMenu"
      popover="manual"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="choiceSearch">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
          aria-hidden
        >
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
        <input
          role="combobox"
          ref={input}
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls="choiceList"
          aria-activedescendant={current && 'choice-' + current.index}
          aria-label={label + ' 검색'}
          placeholder="검색"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            point(-1)
          }}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Tab') {
              dismiss()
              return
            }
            if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) return
            e.preventDefault()
            if (e.key === 'Escape') dismiss()
            else if (e.key === 'Enter') choose(current)
            else if (current)
              point(
                enabled[
                  (enabled.indexOf(current) +
                    (e.key === 'ArrowDown' ? 1 : -1) +
                    enabled.length) %
                    enabled.length
                ].index,
              )
          }}
        />
        <small>{list.length}</small>
      </div>
      <div role="listbox" id="choiceList" aria-label={label}>
        {list.map((o) => (
          <div
            key={o.index}
            role="option"
            id={'choice-' + o.index}
            aria-disabled={o.matches(':disabled')}
            aria-selected={o.selected}
            data-current={current === o}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(o)}
          >
            {label === '데이터셋' && (
              <svg
                aria-hidden
                width="30"
                height="30"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
              >
                <ellipse cx="12" cy="5" rx="8" ry="3" />
                <path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0" />
              </svg>
            )}
            <div>
              {o.label}
              {label === '데이터셋' && o.value !== o.label && <small>{o.value}</small>}
            </div>
            {o.selected && <span aria-hidden>✓</span>}
          </div>
        ))}
      </div>
      {!list.length && <div role="status">검색 결과가 없습니다.</div>}
    </div>
  )
}
