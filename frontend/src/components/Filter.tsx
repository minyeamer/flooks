import { useState, useEffect, useRef } from 'react'
import type { OptionCache, OptionSource } from '../utils/options'
import type { Selection, FilterDef } from '../types'
import { place } from '../utils/place'
export default function Filter({
  staged = false,
  f,
  sel,
  change,
  cache,
  source,
  label,
}: {
  staged?: boolean
  f: FilterDef
  sel: Selection
  change: (k: string, v: string[]) => void
  cache: OptionCache
  source: OptionSource
  label: string
}) {
  const v = sel.filters[f.id] || []
  const [open, toggle] = useState(false),
    [values, set] = useState<string[]>(),
    [err, fail] = useState(false),
    [attempt, retry] = useState(0),
    [draft, update] = useState(v),
    [term, search] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false)
    }
    document.addEventListener('mousedown', close)
    let active = true
    cache
      .read(source)
      .then((items) => {
        if (active) set(items)
      })
      .catch(() => {
        if (active) {
          set(undefined)
          fail(true)
        }
      })
    return () => {
      active = false
      document.removeEventListener('mousedown', close)
    }
  }, [open, cache, source, attempt])
  function stage(next: string[]) {
    update(next)
    if (staged) change(f.id, next)
  }
  function warm() {
    cache.warm(source)
  }
  if (f.type === 'text')
    return (
      <label className="control" style={place(f)}>
        {label}
        {f.operator === 'contains' ? ' 포함' : ''}
        <input
          type="search"
          placeholder="값 입력"
          defaultValue={staged ? undefined : v[0]}
          value={staged ? (v[0] ?? '') : undefined}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onChange={
            staged ? (e) => change(f.id, e.target.value ? [e.target.value] : []) : undefined
          }
          onBlur={(e) => {
            const s = e.target.value.trim()
            if (s !== (v[0] || '')) change(f.id, s ? [s] : [])
          }}
        />
      </label>
    )
  return (
    <div
      className="control"
      style={place(f)}
      ref={ref}
      data-options={f.id}
      onKeyDown={(e) => {
        if (e.key === 'Escape') toggle(false)
      }}
    >
      <button
        onPointerEnter={warm}
        onFocus={warm}
        onClick={() => {
          if (!open) {
            update(v)
            search('')
            fail(false)
            set(cache.peek(source.key))
          }
          toggle(!open)
        }}
        aria-expanded={open}
      >
        <span>
          {label}
          {v.length ? ' · ' + v.join(', ') : ''}
        </span>
        ▾
      </button>
      {open && (
        <aside>
          <input
            autoFocus
            placeholder="검색"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <div>
            {err ? (
              <p role="alert">
                목록 조회 실패{' '}
                <button
                  onClick={() => {
                    fail(false)
                    retry((n) => n + 1)
                  }}
                >
                  다시 시도
                </button>
              </p>
            ) : !values ? (
              <p
                role="status"
                aria-label="옵션 준비 중"
                style={{
                  height: 48,
                  background:
                    'repeating-linear-gradient(var(--border, #edf0f8) 0 12px, transparent 12px 22px)',
                }}
              />
            ) : !values.length && !v.length ? (
              '데이터 없음'
            ) : null}
            {[...new Set([...v, ...(values || [])])]
              .filter((x) => x.toLowerCase().includes(term.toLowerCase()))
              .map((x) => (
                <label key={x}>
                  <input
                    type="checkbox"
                    checked={draft.includes(x)}
                    onChange={() =>
                      stage(draft.includes(x) ? draft.filter((t) => t !== x) : [...draft, x])
                    }
                  />
                  {x}
                </label>
              ))}
          </div>
          <button onClick={() => stage([])}>전체</button>
          <button
            className="primary"
            onClick={() => {
              toggle(false)
              if (!staged) change(f.id, draft)
            }}
          >
            {staged ? '닫기' : '적용'}
          </button>
        </aside>
      )}
    </div>
  )
}
