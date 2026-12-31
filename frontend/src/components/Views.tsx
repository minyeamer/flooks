import Briefing from './Briefing'
import { AccountContext } from '../Profile'
import Modal from './Modal'
import { useContext, createContext, useRef, useState } from 'react'
import { readList, storeList } from '../home/library'
import {
  dashboardLink,
  viewSchema,
  type SavedView,
  type Sorts,
  type ViewState,
} from '../utils/analysis'
import type { Config } from '../types'
import './analysis.css'

export const SortContext = createContext<{
  sorts: Sorts
  set: (id: string, s: Sorts[string]) => void
} | null>(null)
function storage(id: string) {
  return 'views.' + id
}
export function saved(id: string): SavedView[] {
  return readList(storage(id)).flatMap((line) => {
    try {
      const x = JSON.parse(line)
      return typeof x?.name === 'string' && typeof x.id === 'string' ? [x] : []
    } catch {
      return []
    }
  })
}

export function Views({
  config,
  state,
  active,
  report,
  protect,
}: {
  config: Config
  state: ViewState
  active?: string
  report?: string
  protect: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const account = useContext(AccountContext)
  const d = config.dashboard
  const [list, set] = useState(() => saved(d.id))
  const [name, rename] = useState('')
  const [relative, toggle] = useState(false)
  const [message, notify] = useState('')
  const schema = viewSchema(config)
  const pinned =
    state.frame.interval ||
    d.filters.some(
      (f) =>
        config.datasets[f.dataset].dateField === f.field && state.sel.filters[f.id]?.length,
    ) ||
    state.frame.cross.some((p) =>
      Object.keys(p.fields).some((k) =>
        Object.values(config.datasets).some((ds) => ds.dateField === k),
      ),
    ) ||
    state.choice.mode === 'custom'
  function persist(next: SavedView[]) {
    const lines = next.map((x) => JSON.stringify(x))
    storeList(storage(d.id), lines)
    if (JSON.stringify(readList(storage(d.id))) !== JSON.stringify(lines)) {
      notify('브라우저 저장 공간을 확인하세요.')
      return false
    }
    set(next)
    return true
  }
  function save() {
    const existing = list.find((v) => v.name === name.trim())
    if (existing && !confirm('같은 이름의 보기를 덮어쓸까요?')) return
    const id = existing?.id || crypto.randomUUID()
    if (
      !persist([
        { ...state, id, name: name.trim(), schema, relative: relative && !pinned },
        ...list.filter((x) => x.id !== id),
      ])
    )
      return
    protect(id)
    rename('')
    notify('현재 보기를 저장했습니다.')
  }
  return (
    <>
      <button
        onClick={() => {
          set(saved(d.id))
          notify('')
          dialog.current?.showModal()
        }}
      >
        저장된 보기
      </button>
      <Modal manual className="analysisDialog" ref={dialog} aria-label="저장된 보기">
        <div className="analysisHead">
          <h2>저장된 보기</h2>
          <button onClick={() => dialog.current?.close()}>닫기</button>
        </div>
        <p>
          현재 브라우저에 필터, 기간, 표 정렬을 저장합니다. 연결된 기간은 기준 기간을 따릅니다.
        </p>
        <form
          className="analysisLine"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <input
            aria-label="보기 이름"
            placeholder="보기 이름"
            value={name}
            maxLength={60}
            onChange={(e) => rename(e.target.value)}
          />
          <select
            aria-label="기간 저장 방식"
            value={relative && !pinned ? 'relative' : 'fixed'}
            onChange={(e) => toggle(e.target.value === 'relative')}
          >
            <option value="fixed">지정 날짜 유지</option>
            <option disabled={!!pinned} value="relative">
              어제까지 같은 일수
            </option>
          </select>
          <button className="primary" disabled={!name.trim()}>
            저장
          </button>
        </form>
        {!!pinned && (
          <p>
            특정 날짜 선택이나 직접 지정한 비교일을 해제하면 상대 기간을 사용할 수 있습니다.
          </p>
        )}
        {account.enabled && <Briefing config={config} state={state} />}
        {list.map((v) => (
          <div className="analysisLine" key={v.id}>
            <div>
              <b>{v.name}</b>
              <small>
                {v.schema !== schema
                  ? '보고서 구성이 변경되었습니다'
                  : v.relative
                    ? '어제까지 같은 일수'
                    : v.sel.dateRange.start + ' – ' + v.sel.dateRange.end}
              </small>
            </div>
            <button
              disabled={v.schema !== schema}
              onClick={() => location.assign(dashboardLink(d.id, v.id, report))}
            >
              적용
            </button>
            <button
              onClick={() => {
                if (
                  confirm('저장된 보기를 삭제할까요?') &&
                  persist(list.filter((x) => x.id !== v.id)) &&
                  active === v.id
                )
                  protect('')
              }}
            >
              삭제
            </button>
          </div>
        ))}
        <p>공유 링크에는 개인 보기와 필터 값이 포함되지 않습니다.</p>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                new URL(dashboardLink(d.id, undefined, report), location.href).href,
              )
              notify('보고서 링크를 복사했습니다.')
            } catch {
              notify('링크를 복사할 수 없습니다.')
            }
          }}
        >
          보고서 링크 복사
        </button>
        <p role="status">{message}</p>
      </Modal>
    </>
  )
}
