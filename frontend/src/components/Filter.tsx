import { useState, useEffect, useRef } from 'react'
import { api } from '../api'
import type { Selection, FilterDef } from '../types'
import { place } from '../utils/place'
export default function Filter({
  f,
  sel,
  change,
  dashboard,
  label,
}: {
  f: FilterDef
  sel: Selection
  change: (k: string, v: string[]) => void
  dashboard: string
  label: string
}) {
  const v = sel.filters[f.id] || []
  const [open, toggle] = useState(false),
    [values, set] = useState<string[]>(),
    [err, fail] = useState(''),
    [draft, update] = useState(v),
    [term, search] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false)
    }
    document.addEventListener('mousedown', close)
    const abort = new AbortController()
    set(undefined)
    fail('')
    update(v)
    search('')
    api<{ choice: string }[]>('values', { dashboard, filter: f.id, ...sel }, abort.signal)
      .then((r) => set(r.map((x) => x.choice).filter(Boolean)))
      .catch((e) => {
        if (!abort.signal.aborted) fail(e.message)
      })
    return () => {
      document.removeEventListener('mousedown', close)
      abort.abort()
    }
  }, [open, sel])
  if (f.type === 'text')
    return (
      <label className="control" style={place(f)}>
        {label}
        {f.operator === 'contains' ? ' 포함' : ''}
        <input
          type="search"
          placeholder="값 입력"
          defaultValue={v[0]}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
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
      onKeyDown={(e) => {
        if (e.key === 'Escape') toggle(false)
      }}
    >
      <button onClick={() => toggle(!open)} aria-expanded={open}>
        <span>
          {label}
          {v.length ? ' · ' + v.join(', ') : ''}
        </span>
        ▾
      </button>
      {open && (
        <aside>
          <input autoFocus placeholder="검색" value={term} onChange={(e) => search(e.target.value)} />
          <div>
            {err || (!values ? '불러오는 중…' : !values.length ? '데이터 없음' : '')}
            {[...new Set([...v, ...(values || [])])]
              .filter((x) => x.toLowerCase().includes(term.toLowerCase()))
              .map((x) => (
                <label key={x}>
                  <input
                    type="checkbox"
                    checked={draft.includes(x)}
                    onChange={() =>
                      update(draft.includes(x) ? draft.filter((t) => t !== x) : [...draft, x])
                    }
                  />
                  {x}
                </label>
              ))}
          </div>
          <button onClick={() => update([])}>전체</button>
          <button
            className="primary"
            onClick={() => {
              toggle(false)
              change(f.id, draft)
            }}
          >
            적용
          </button>
        </aside>
      )}
    </div>
  )
}
