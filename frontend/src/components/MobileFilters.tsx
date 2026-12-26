import { useMemo, useState, useLayoutEffect, useRef } from 'react'
import type { Config, Selection } from '../types'
import { applySelection } from '../utils/explore'
import { scopedSelection, type Dates } from '../utils/date'
import Modal from './Modal'
import Filter from './Filter'
import { useOptions } from './useOptions'

export function MobileFilters({
  focus,
  config,
  selection,
  dates,
  close,
  apply,
}: {
  focus: string
  config: Config
  selection: Selection
  dates: Record<string, Dates>
  close: () => void
  apply: (s: Selection) => void
}) {
  const [draft, set] = useState(selection)
  const d = config.dashboard
  const target = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    target.current?.scrollIntoView({ block: 'center' })
    target.current?.querySelector<HTMLElement>('input,button')?.focus()
  }, [])
  const scoped = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(dates).map((id) => [
          id,
          scopedSelection(d, config.datasets, draft, dates, id),
        ]),
      ),
    [config, draft, dates],
  )
  const { cache, sources } = useOptions(
    config,
    draft,
    false,
    scoped,
    '.phoneSheet [data-options]',
  )
  return (
    <Modal className="phoneSheet" aria-label="필터" onClose={close}>
      <h2>필터</h2>
      <div className="sheetBody">
        {d.filters.map((f) => (
          <div key={f.id} ref={focus === f.id ? target : undefined}>
            <Filter
              key={f.type === 'text' ? f.id : sources[f.id]?.key}
              f={f}
              sel={draft}
              change={(id, v) => set((s) => applySelection(config, s, id, v))}
              cache={cache}
              source={sources[f.id]}
              label={config.datasets[f.dataset].dimensions[f.field].label}
              staged
            />
            {!!draft.filters[f.id]?.length && (
              <button onClick={() => set((s) => applySelection(config, s, f.id, []))}>
                해제
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="sheetActions">
        <button
          onClick={() =>
            set({ ...draft, filters: Object.fromEntries(d.filters.map((f) => [f.id, []])) })
          }
        >
          전체 해제
        </button>
        <button onClick={close}>취소</button>
        <button className="primary" onClick={() => apply(draft)}>
          일괄 적용
        </button>
      </div>
    </Modal>
  )
}
