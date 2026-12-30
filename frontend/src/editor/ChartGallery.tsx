import { graphs, type Graph } from '../utils/graph'
import { useState } from 'react'
import Modal from '../components/Modal'
import { types } from '../home/library'
import type { Dataset, Definition } from '../types'
import {
  buildChart,
  check,
  excluded,
  kinds,
  propose,
  readFields,
  rules,
  type Kind,
  type Mapping,
  type Restrictions,
} from './gallery'
import { FieldEditor } from './FieldEditor'
import './gallery.css'

export function GraphIcon({ g }: { g: Graph }) {
  const full = g === 'percent' || g === 'horizontalPercent'
  const grouped = g === 'grouped' || g === 'horizontal'
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
      {g === 'pie' || g === 'donut' ? (
        <>
          <circle
            cx="12"
            cy="12"
            r={g === 'pie' ? 5 : 8}
            fill="none"
            stroke="currentColor"
            strokeWidth={g === 'pie' ? 10 : 4}
            opacity=".35"
          />
          <path
            d={
              g === 'pie'
                ? 'M12 2A10 10 0 0 1 22 12H12Z'
                : 'M12 2A10 10 0 0 1 22 12H18A6 6 0 0 0 12 6Z'
            }
          />
        </>
      ) : g === 'trend' || g === 'area' ? (
        <>
          <path d="M2 17L9 7L15 13L22 4" stroke="currentColor" fill="none" strokeWidth="2" />
          {g === 'area' ? (
            <path d="M2 17L9 7L15 13L22 4V21H2Z" opacity=".3" />
          ) : (
            <path
              d="M2 9L9 16L15 10L22 18"
              stroke="currentColor"
              opacity=".55"
              fill="none"
              strokeWidth="2"
            />
          )}
        </>
      ) : (
        <>
          <g transform={g.startsWith('horizontal') ? 'rotate(90 12 12)' : undefined}>
            {[6, 11, 8].map((h, i) => (
              <g key={i} transform={'translate(' + (2 + 7 * i) + ' 0)'}>
                <rect
                  y={21 - h}
                  width={grouped ? 2.5 : 5}
                  height={h}
                  opacity={g === 'combo' ? 0.5 : 1}
                />
                {g !== 'combo' && (
                  <rect
                    x={grouped ? 3 : 0}
                    y={grouped ? 9 + i * 3 : full ? 3 : 14 - h}
                    width={grouped ? 2.5 : 5}
                    height={grouped ? 12 - i * 3 : full ? 17 - h : 6}
                    opacity=".45"
                  />
                )}
              </g>
            ))}
          </g>
          {g === 'combo' && (
            <path d="M1 11L9 5L15 9L23 2" fill="none" stroke="currentColor" strokeWidth="2" />
          )}
        </>
      )}
    </svg>
  )
}

const paths = {
  table: 'M4 6H44 M4 13H44 M4 20H44 M4 27H44 M18 6V27 M32 6V27',
  pivot: 'M4 6H44 M4 13H44 M4 20H44 M4 27H44 M13 6V27 M28 13V27 M10 17H6 M10 24H6',
  scorecard: 'M5 7H24 M7 16L11 13V26 M17 16Q17 11 22 13T17 26H26 M32 21L37 16L43 21',
  line: 'M3 25L14 12L22 19L34 6L44 10 M3 17L13 21L24 10L34 20L44 16',
  bar: 'M7 27V16H12V27Z M21 27V6H26V27Z M35 27V11H40V27Z',
}
export function Thumbnail({ type }: { type: Kind }) {
  return (
    <svg aria-hidden="true" width="48" height="32" viewBox="0 0 48 32">
      <path
        d={paths[type]}
        stroke="currentColor"
        fill={type === 'bar' ? 'currentColor' : 'none'}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  )
}

type Props = {
  d: Dataset
  current?: Definition
  limits?: Restrictions
  value: Mapping
  change: (m: Mapping) => void
}
export function ChartGallery({ d, current, limits, value, change }: Props) {
  const { type } = value
  const graph =
    value.graph ||
    (type === 'bar'
      ? current?.denominator && current.type === 'bar'
        ? 'percent'
        : 'grouped'
      : undefined)
  function chooseGraph(kind: 'line' | 'bar', graph?: Graph) {
    const base =
      type === kind
        ? value
        : current?.type === kind
          ? readFields(current)
          : propose(kind, current)
    change({ ...base, graph })
  }
  const variant =
    type === 'table' || type === 'pivot'
      ? 'totals'
      : type === 'scorecard'
        ? 'previous'
        : 'bottom'
  const useVariant = value.preset
    ? value.preset === variant
    : variant === 'totals'
      ? !current || current.showTotals
      : variant === 'previous'
        ? !current
        : current?.legend?.position === 'bottom'
  const { problem } = check(value, d, current, limits)
  const choices = kinds.map((k) => ({ k, ...check(propose(k, current), d, current, limits) }))
  return (
    <div className="chartGallery">
      <div className="galleryGrid" role="group" aria-label="차트 유형">
        {choices.map(({ k, ...status }) => {
          const same = current?.type === k && !current.graph
          const hint = same
            ? '현재 유형'
            : status.blocked
              ? '지원 불가'
              : !current
                ? '새 차트'
                : (type === k ? problem : status.problem)
                  ? '필드 선택 필요'
                  : '바로 전환'
          return (
            <button
              key={k}
              type="button"
              aria-label={types[k]}
              aria-pressed={type === k && !value.graph}
              disabled={!!status.blocked && !same}
              onClick={() => {
                if (k === 'line' || k === 'bar')
                  chooseGraph(k, k === 'bar' ? 'grouped' : undefined)
                else if (type !== k) change(same ? readFields(current) : propose(k, current))
              }}
            >
              <Thumbnail type={k} />
              <b>{types[k]}</b>
              <small>{hint}</small>
            </button>
          )
        })}
      </div>
      {choices.map(({ k, blocked }) => {
        return (
          blocked &&
          k !== current?.type && (
            <small key={k}>
              {types[k]} · {blocked}
            </small>
          )
        )
      })}
      <div className="graphChoices" role="group" aria-label="그래프 표시 방식">
        {(Object.keys(graphs) as Graph[]).map((g) => {
          const kind = g === 'area' ? 'line' : 'bar'
          const blocked = choices.find((item) => item.k === kind)?.blocked
          return (
            <button
              key={g}
              type="button"
              aria-pressed={graph === g}
              disabled={!!blocked}
              title={blocked || graphs[g]}
              onClick={() => chooseGraph(kind, g)}
            >
              <GraphIcon g={g} />
              {graphs[g]}
            </button>
          )
        })}
      </div>
      <p>
        {graph === 'combo'
          ? '첫 지표는 왼쪽 축 막대, 두 번째 지표는 오른쪽 축 선으로 표시합니다.'
          : graph === 'pie' || graph === 'donut'
            ? '항목 1개 · 숫자 지표 1개'
            : graph === 'trend'
              ? '날짜 1개 · 숫자 지표 1개 이상'
              : rules[type].hint}
      </p>
      {(current?.type !== type || current.graph !== value.graph) && (
        <>
          <FieldEditor key={type} {...{ current, value, d, limits, change }} draft />
          <div className="galleryFields">
            <b>표시 방식</b>
            <div>
              <select
                aria-label="표시 방식"
                value={useVariant ? variant : 'standard'}
                onChange={(e) =>
                  change({ ...value, preset: e.target.value as Mapping['preset'] })
                }
              >
                <option value="standard">{variant === 'bottom' ? '상단 범례' : '기본'}</option>
                <option value={variant}>
                  {
                    { totals: '합계 표시', previous: '직전 기간 비교', bottom: '하단 범례' }[
                      variant
                    ]
                  }
                </option>
              </select>
            </div>
          </div>
          {problem && <span role="status">{problem}</span>}
        </>
      )}
    </div>
  )
}

type DialogProps = {
  datasets: Record<string, Dataset>
  current?: Definition
  count: number
  compare: boolean
  sharedCompare: boolean
  sums?: string[]
  close: () => void
  apply: (chart: Definition, copy: boolean) => void
}
export function GalleryDialog({
  datasets,
  current,
  count,
  compare,
  sharedCompare,
  sums,
  close,
  apply,
}: DialogProps) {
  const [dataset, choose] = useState(current?.dataset || Object.keys(datasets)[0])
  const [value, change] = useState(() => (current ? readFields(current) : propose('table')))
  const [copy, setCopy] = useState(count > 1)
  const d = datasets[dataset]
  const limits = { compare: copy ? compare : sharedCompare, sums }
  const next = buildChart(value, dataset, current?.id || '', current)
  const same = current?.type === value.type && current.graph === value.graph
  const lost = current && !same ? excluded(current, next, d) : []
  const problem = d
    ? check(value, d, current, limits).problem
    : '사용 가능한 데이터셋이 없습니다.'
  const title = current ? '차트 유형 변경' : '차트 추가'
  return (
    <Modal className="galleryDialog" aria-label={title} onClose={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!same && !problem) apply(next, copy)
        }}
      >
        <h2>{title}</h2>
        {current ? (
          <p>
            {current.title || current.id} · {d.name || dataset}
          </p>
        ) : (
          <label>
            데이터셋
            <select
              value={dataset}
              onChange={(e) => {
                choose(e.target.value)
                change(propose(value.type))
              }}
            >
              {Object.entries(datasets).map(([id, ds]) => (
                <option key={id} value={id}>
                  {ds.name || id}
                </option>
              ))}
            </select>
          </label>
        )}
        {count > 1 && (
          <label>
            공유 범위 · {count}개 배치에서 사용 중
            <select
              value={copy ? 'copy' : 'all'}
              onChange={(e) => setCopy(e.target.value === 'copy')}
            >
              <option value="copy">이 배치만 변경 · 독립 복사본 생성</option>
              <option value="all">원본 변경 · 공유된 {count}개 배치 모두 반영</option>
            </select>
          </label>
        )}
        {d ? <ChartGallery {...{ d, current, limits, value, change }} /> : <p>{problem}</p>}
        {!same && current && (
          <div className="gallerySummary" aria-live="polite">
            <div>유지 · 데이터셋, 기간, 필터, 제목 및 공통 스타일</div>
            {!!lost.length && <div>제외 · {lost.join(', ')}</div>}
            {value.type === 'scorecard' && (
              <label key={value.metrics[0]}>
                <input type="checkbox" required />
                행과 열을 합쳐 선택 기간과 필터 전체에서 대표 지표를 다시 집계합니다.
              </label>
            )}
          </div>
        )}
        <div className="galleryActions">
          <button type="button" onClick={close}>
            취소
          </button>
          <button type="submit" className="primary" disabled={same || !!problem}>
            {current ? '변경 적용' : '차트 추가'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
