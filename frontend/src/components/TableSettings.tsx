import { createContext, useState, useContext } from 'react'
import type { Dataset, Definition, TableOptions } from '../types'
import { cleanOptions, viewerChart } from '../utils/tableOptions'
import Modal from './Modal'
import './tableSettings.css'

type Props = { c: Definition; d: Dataset }
type Settings = Record<string, TableOptions>
export const TableContext = createContext<{
  settings: Settings
  set: (id: string, t?: TableOptions) => void
} | null>(null)

export function TableSettings({
  c,
  d,
  value,
  change,
  editor = false,
}: Props & { value: TableOptions; change: (t: TableOptions) => void; editor?: boolean }) {
  const [search, find] = useState('')
  const available = editor
    ? Object.keys(d.metrics).filter((k) => !c.metrics.includes(k))
    : c.tableOptions?.optionalMetrics || []
  const selected = value.optionalMetrics || []
  const matches = available.filter((k) =>
    (d.metrics[k].label + ' ' + k).toLowerCase().includes(search.trim().toLowerCase()),
  )
  function update(patch: TableOptions) {
    change(cleanOptions(c, { ...value, ...patch }, editor ? undefined : available))
  }
  return (
    <div className="tableSettings">
      {!!available.length && (
        <section>
          <strong>{editor ? '조회자에게 허용할 추가 지표' : '추가 지표'}</strong>
          {editor && (
            <small>선택한 지표는 조회 결과에 포함되며, 조회자가 표시 여부를 결정합니다.</small>
          )}
          {available.length > 6 && (
            <input
              type="search"
              placeholder="지표 이름 또는 ID 검색"
              aria-label="추가 지표 검색"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          )}
          <div className="metricChoices">
            {!matches.length && <small>검색 결과가 없습니다.</small>}
            {matches.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={selected.includes(k)}
                  onChange={(e) =>
                    update({
                      optionalMetrics: available.filter((id) =>
                        id === k ? e.target.checked : selected.includes(id),
                      ),
                    })
                  }
                />
                {d.metrics[k].label}
              </label>
            ))}
          </div>
        </section>
      )}
      {c.type === 'pivot' && (
        <>
          <label>
            기본 펼침 단계
            <select
              value={value.expandDepth || 0}
              onChange={(e) => update({ expandDepth: +e.target.value })}
            >
              <option value={0}>모두 펼치기</option>
              {c.rows.slice(0, -1).map((k, i) => (
                <option key={k} value={i + 1}>
                  {i + 1}단계 · {d.dimensions[k].label}
                </option>
              ))}
            </select>
          </label>
          {c.rows.length > 1 && (
            <label>
              소계 위치
              <select
                value={value.subtotals || ''}
                onChange={(e) =>
                  update({ subtotals: e.target.value as TableOptions['subtotals'] })
                }
              >
                <option value="">숨김</option>
                <option value="top">그룹 위</option>
                <option value="bottom">그룹 아래</option>
              </select>
            </label>
          )}
          <strong>단계별 정렬과 표시 개수</strong>
          <small>
            각 그룹 안에서 정렬합니다. 0은 전체 표시이며 합계는 표시 개수와 무관하게 전체를
            집계합니다.
          </small>
          {c.rows.map((k, i) => {
            const level = value.levels?.[k] || {}
            const patch = (v: typeof level) =>
              update({ levels: { ...value.levels, [k]: { ...level, ...v } } })
            const name = d.dimensions[k].label
            return (
              <section key={k}>
                <b>
                  {i + 1}단계 · {name}
                </b>
                <div className="levelFields">
                  <label>
                    기준
                    <select
                      aria-label={name + ' 정렬 기준'}
                      value={level.field || ''}
                      onChange={(e) => patch({ field: e.target.value })}
                    >
                      <option value="">기본 순서</option>
                      <option value={k}>{name}</option>
                      {[...c.metrics, ...(editor ? selected : available)].map((id) => (
                        <option key={id} value={id}>
                          {d.metrics[id].label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    순서
                    <select
                      aria-label={name + ' 정렬 방향'}
                      disabled={!level.field}
                      value={level.direction || 'desc'}
                      onChange={(e) => patch({ direction: e.target.value as 'asc' | 'desc' })}
                    >
                      <option value="desc">내림차순</option>
                      <option value="asc">오름차순</option>
                    </select>
                  </label>
                  <label>
                    개수
                    <input
                      aria-label={name + ' 표시 개수'}
                      type="number"
                      min="0"
                      placeholder="전체"
                      value={level.limit || ''}
                      onChange={(e) =>
                        patch({ limit: Math.max(0, Math.floor(+e.target.value)) })
                      }
                    />
                  </label>
                </div>
              </section>
            )
          })}
        </>
      )}
      {c.showTotals && (
        <label>
          총계 위치
          <select
            value={value.totalPosition || 'bottom'}
            onChange={(e) =>
              update({ totalPosition: e.target.value as TableOptions['totalPosition'] })
            }
          >
            <option value="bottom">표 하단</option>
            <option value="top">헤더 아래</option>
          </select>
        </label>
      )}
    </div>
  )
}

export function useTableView(
  c: Definition,
  d: Dataset,
  onApply?: (next?: TableOptions) => void,
) {
  const session = useContext(TableContext)
  const [draft, edit] = useState<TableOptions>()
  if (!session || !['table', 'pivot'].includes(c.type)) return { chart: c, tools: null }
  const initial = { ...c.tableOptions, optionalMetrics: [] }
  const active = session.settings[c.id]
  const chart = viewerChart(c, active)
  const tools = (c.type === 'pivot' ||
    !!c.tableOptions?.optionalMetrics?.length ||
    c.showTotals) && (
    <>
      <button
        type="button"
        className="tableExplore"
        aria-label={c.title + ' 표 설정'}
        data-custom={!!active}
        onClick={() => edit(active || initial)}
      >
        표 설정{active ? ' •' : ''}
      </button>
      {draft && (
        <Modal className="tableDialog" aria-label="표 설정" onClose={() => edit(undefined)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              session.set(c.id, draft)
              onApply?.(draft)
              edit(undefined)
            }}
          >
            <h3>표 설정</h3>
            <p>현재 조회 화면에만 적용됩니다.</p>
            <TableSettings c={c} d={d} value={draft} change={edit} />
            <div className="tableDialogActions">
              <button
                type="button"
                onClick={() => {
                  session.set(c.id)
                  onApply?.()
                  edit(undefined)
                }}
              >
                기본값 복원
              </button>
              <button type="button" onClick={() => edit(undefined)}>
                취소
              </button>
              <button type="submit">적용</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
  return { chart, tools }
}
