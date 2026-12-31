import { DrillEditor } from './DrillEditor'
import { Goal, ColorPins, colorField } from './StyleTools'
import { TableSettings } from '../components/TableSettings'
import { circular, graphs, normalized } from '../utils/graph'
import { useState } from 'react'
import { FieldEditor } from './FieldEditor'
import { applyFields } from './fieldEdit'
import { readFields } from './gallery'
import { GraphIcon, Thumbnail } from './ChartGallery'
import type { Kind } from './gallery'
import { types } from '../home/library'
import { format } from '../utils/format'
import './appearance.css'
import {
  resolvedChart,
  copyStyle,
  styleFields,
  seriesColor,
  cellStyle,
} from '../utils/chart'
import type { Definition, Dataset, ColumnStyle } from '../types'
import { fresh, key, type Draft, type Item, type Session } from './model'

export function newChart(type: string, d: Dataset, dataset: string, id: string) {
  const [first, second] = Object.keys(d.dimensions)
  const metric = Object.keys(d.metrics || {})[0]
  const x = d.dateField,
    series = Object.keys(d.dimensions).find((k) => k !== x)
  if (!metric) throw Error('등록된 지표가 없습니다.')
  if (type === 'pivot' && !second)
    throw Error('두 개 이상의 차원이 필요합니다.')
  const options: Record<string, object> = {
    scorecard: { metric, comparison: 'previous_period' },
    line: {
      x,
      series,
      y: metric,
      xFormat: 'MM/DD',
      yFormat: 'compact_ko',
      legend: { position: 'top' },
    },
    bar: { x: series || first, metrics: [metric] },
    table: { rows: [first], metrics: [metric], showTotals: true },
    pivot: { rows: [first], columns: [second], metrics: [metric], showTotals: true },
  }
  return { id, type, dataset, ...options[type] } as Definition
}
export function createItem(type: string, draft: Draft, s: Session): Draft {
  const first = draft.items.find((i) => i.box.chart)?.box.chart
  const dataset =
    Object.keys(s.datasets).find(
      (k) =>
        Object.keys(s.datasets[k].dimensions).length > 0 &&
        Object.keys(s.datasets[k].metrics || {}).length > 0 &&
        draft.items.every(
          (i) =>
            i.kind !== 'filters' ||
            i.box.scope?.length ||
            s.datasets[k].dimensions[i.box.field!],
        ),
    ) || (first ? draft.charts[first].dataset : Object.keys(s.datasets)[0])
  const d = s.datasets[dataset]
  if (!d && type !== 'texts') throw Error('먼저 데이터셋을 등록하세요.')
  const { canvas } = s.resolved
  const box: Item['box'] = {
    x: 12,
    y: 12,
    width: Math.min(canvas.width - 12, 220),
    height: Math.min(canvas.height - 12, 96),
  }
  const item: Item = { key: key(), kind: 'texts', box }
  if (type === 'texts') {
    Object.assign(box, { height: 36, text: '새 텍스트', size: 18, color: '#28326a' })
  } else if (type === 'filters') {
    item.kind = 'filters'
    Object.assign(box, {
      height: 38,
      id: fresh('filter', Object.fromEntries(draft.items.map((i) => [i.box.id, true]))),
      type: 'multiSelect',
      dataset,
      field: Object.keys(d.dimensions)[0],
    })
  }
  return { ...draft, items: [...draft.items, item] }
}
type Options = Record<string, string>
const labels = (fields: Dataset['metrics']) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.label]))
const formats = {
  '': '기본값',
  number: '숫자',
  compact_ko: '한국식 축약',
  percent: '백분율',
  currency_krw: '원화',
}
const operators = { eq: '일치', contains: '포함', in: '목록 중 하나', between: '범위' }
function pick(label: string, value: string, options: Options, set: (v: string) => void) {
  return (
    <label>
      {label}
      <select value={value ?? ''} onChange={(e) => set(e.target.value)}>
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  )
}
function field(
  label: string,
  value: string | number | null,
  set: (v: string) => void,
  type = 'text',
  hint = '',
) {
  return (
    <label>
      {label}
      <input
        type={type}
        value={value ?? ''}
        placeholder={hint}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
function flag(label: string, v: boolean, set: (v: boolean) => void) {
  return (
    <label className="flag">
      <input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  )
}
function list(
  label: string,
  values: string[],
  options: Options,
  update: (v: string[]) => void,
) {
  const available = Object.fromEntries(
    Object.entries(options).filter(([k]) => !values.includes(k)),
  )
  return (
    <div className="list">
      <b>{label}</b>
      {values.map((k, i) => (
        <div key={k}>
          {options[k] || k}
          <button
            disabled={!i}
            aria-label="위로"
            onClick={() => {
              const a = [...values]
              a.splice(i, 1)
              a.splice(i - 1, 0, k)
              update(a)
            }}
          >
            ↑
          </button>
          <button aria-label="제거" onClick={() => update(values.filter((v) => v !== k))}>
            ×
          </button>
        </div>
      ))}
      {Object.keys(available).length > 0 &&
        pick('', '', { '': '＋ ' + label + ' 추가', ...available }, (v) => {
          if (v) update([...values, v])
        })}
    </div>
  )
}
function values(label: string, current: string[], update: (v: string[]) => void) {
  return (
    <label>
      {label}
      <textarea
        rows={2}
        placeholder="한 줄에 하나씩 입력"
        value={(current || []).join('\n')}
        onChange={(e) => update(e.target.value ? e.target.value.split('\n') : [])}
      />
    </label>
  )
}
type Props = {
  copiedStyle?: Definition
  copyStyleFrom: (value:Definition)=>void
  rows: import('../types').Row[]
  dragging: (active: boolean) => void
  gallery: (count: number) => void
  tab: string
  commit: (v: Draft) => void
  session: Session
  draft: Draft
  item: Item
  patch: (v: Partial<Item['box']>) => void
  chart: (v: Definition) => void
}
export function Properties({
  copiedStyle,
  copyStyleFrom,
  rows,
  dragging,
  gallery,
  session: s,
  draft,
  item,
  patch,
  chart,
  tab,
  commit,
}: Props) {
  const b = item.box
  const sets = Object.fromEntries(Object.entries(s.datasets).map(([k, d]) => [k, d.name || k]))
  const panels = draft.items.filter((i) => i.box.chart)
  if (item.kind === 'texts')
    return (
      <>
        {field('내용', b.text!, (text) => patch({ text }))}
        {field('글자 크기', b.size!, (v) => patch({ size: +v }), 'number')}
        {field('글자색', b.color!, (color) => patch({ color }), 'color')}
      </>
    )
  if (item.kind === 'datePicker') {
    const names = new Set(
      panels.flatMap((i) => s.parameterNames?.[draft.charts[i.box.chart!].dataset] || []),
    )
    const options = b.options || []
    return (
      <>
        {flag('하루만 선택', !!b.single, (single) => patch({ single }))}
        {pick(
          '조회 배치 파라미터',
          b.parameter || '',
          { '': '사용 안 함', ...Object.fromEntries([...names].map((k) => [k, k])) },
          (parameter) =>
            patch({
              parameter: parameter || undefined,
              options: parameter ? [{ label: '기본', value: 0 }] : undefined,
            }),
        )}
        {b.parameter && (
          <>
            <p>
              첫 항목이 기본값입니다. 같은 이름의 정수 파라미터를 사용하는 차트에 적용됩니다.
            </p>
            {options.map((o, i) => {
              const edit = (v: Partial<typeof o>) =>
                patch({ options: options.map((a, j) => (i === j ? { ...a, ...v } : a)) })
              return (
                <div key={i} className="condition">
                  <div className="tools">
                    {field('배치 이름', o.label, (label) => edit({ label }))}
                    {field('정수 값', o.value, (value) => edit({ value: +value }), 'number')}
                  </div>
                  <button
                    disabled={options.length === 1}
                    onClick={() => patch({ options: options.filter((_, j) => j !== i) })}
                  >
                    배치 삭제
                  </button>
                </div>
              )
            })}
            <button
              onClick={() =>
                patch({
                  options: [
                    ...options,
                    { label: '새 배치', value: Math.max(...options.map((o) => o.value)) + 1 },
                  ],
                })
              }
            >
              ＋ 배치 추가
            </button>
          </>
        )}
      </>
    )
  }
  if (item.kind === 'filters') {
    const dataset = b.dataset || draft.charts[panels[0].box.chart!].dataset
    const choices = Object.fromEntries(
      panels.map((i) => {
        const a = draft.charts[i.box.chart!]
        return [a.id, a.title || s.datasets[a.dataset].metrics[a.metric]?.label || a.id]
      }),
    )
    return (
      <>
        {pick('데이터셋', dataset, sets, (k) =>
          patch({ dataset: k, field: Object.keys(s.datasets[k].dimensions)[0], default: [] }),
        )}
        {pick('필드', b.field!, labels(s.datasets[dataset].dimensions), (field) =>
          patch({ field, default: [] }),
        )}
        {pick('입력 방식', b.type!, { text: '텍스트', multiSelect: '다중 선택' }, (type) =>
          patch({ type, operator: type === 'text' ? 'eq' : 'in', default: [] }),
        )}
        {b.type === 'text' &&
          pick('검색', b.operator || 'eq', { eq: '일치', contains: '포함' }, (operator) =>
            patch({ operator }),
          )}
        {values('기본값', b.default || [], (v) => patch({ default: v }))}
        {flag('독립 필터', !!b.independent, (independent) => patch({ independent }))}
        {list('적용 차트', b.scope || [], choices, (scope) => patch({ scope }))}
        {!b.scope?.length && <p>선택하지 않으면 모든 차트에 적용됩니다.</p>}
      </>
    )
  }
  const c = draft.charts[b.chart!],
    d = s.datasets[c.dataset]
  const dims = labels(d.dimensions),
    metrics = labels(d.metrics)
  const update = (v: Partial<Definition>) => chart({ ...c, ...v })
  const count =
    Math.max(0, (s.usage[c.id] || 0) - s.resolved.panels.filter((p) => p.chart === c.id).length) +
    panels.filter((i) => i.box.chart === c.id).length
  const conditions = c.filters || []
  const line = c.type === 'line',
    bar = c.type === 'bar',
    card = c.type === 'scorecard'
  const unused = [
    ...new Set([...Object.keys(c.columnStyles || {}), ...Object.keys(c.heatmap || {})]),
  ].filter((k) => !styleFields(c).includes(k) || (!d.metrics[k] && !d.dimensions[k]))
  if (tab === '스타일')
    return (
      <>
        {unused.map((k) => (
          <button
            key={k}
            onClick={() => {
              const columnStyles = { ...c.columnStyles }
              const heatmap = { ...c.heatmap }
              delete columnStyles[k]
              delete heatmap[k]
              update({ columnStyles, heatmap })
            }}
          >
            사용하지 않는 서식 제거 · {k}
          </button>
        ))}
        <div className="styleActions">
          <button onClick={() => copyStyleFrom(structuredClone(c))}>스타일 복사</button>
          <button
            disabled={!copiedStyle || copiedStyle.type !== c.type}
            onClick={() => copiedStyle && chart(copyStyle(copiedStyle, c))}
          >
            스타일 붙여넣기
          </button>
          {copiedStyle && (
            <small role="status">
              복사됨 · {copiedStyle.title || copiedStyle.id}
              {copiedStyle.type !== c.type ? ' · 같은 유형에만 붙여넣을 수 있습니다.' : ''}
            </small>
          )}
        </div>
        {pick(
          '서식 가져오기',
          '',
          {
            '': '같은 유형의 차트 선택',
            ...Object.fromEntries(
              Object.values(draft.charts)
                .filter((x) => x.id !== c.id && x.type === c.type)
                .map((x) => [x.id, x.title || x.id]),
            ),
          },
          (id) => {
            if (id) chart(copyStyle(draft.charts[id], c))
          },
        )}
        <p>데이터 연결을 유지하고 같은 이름의 필드에 서식을 복사합니다.</p>
        <Appearance key={c.id} {...{ draft, c, commit, chart }} />
        {colorField(c) && (
          <ColorPins
            key={c.id + colorField(c)}
            c={c}
            draft={draft}
            commit={commit}
            rows={rows}
            label={dims[colorField(c)]}
          />
        )}
        {(line || bar) && <Series key={c.id} {...{ c, update, metrics }} />}
        {c.type === 'table' &&
          field(
            '최소 행 높이 (px)',
            c.rowHeight || '',
            (v) => update({ rowHeight: Math.max(0, Math.floor(+v)) || undefined }),
            'number',
            '자동',
          )}
        {(line || bar) &&
          pick(
            '범례 위치',
            c.legend?.position || 'top',
            { top: '위', bottom: '아래', left: '왼쪽', right: '오른쪽', hidden: '숨김' },
            (position) => update({ legend: { position } }),
          )}
        {(line || bar) && <small>좁은 차트에서는 좌우 범례가 위로 이동합니다.</small>}
        {(line || bar) && !circular(c.graph) && <Goal key={c.id} c={c} update={update} />}
        {line && (
          <>
            {pick('세로축 형식', c.yFormat, formats, (yFormat) => update({ yFormat }))}
            {pick('툴팁', c.tooltipFormat, formats, (tooltipFormat) =>
              update({ tooltipFormat }),
            )}
            {flag('월/일 표시', c.xFormat === 'MM/DD', (v) =>
              update({ xFormat: v ? 'MM/DD' : '' }),
            )}
          </>
        )}
        <Columns
          key={'fields-' + c.id}
          c={resolvedChart(c, draft.presets)}
          d={d}
          update={update}
          names={{ ...dims, ...metrics }}
        />
      </>
    )
  return (
    <>
      <p>{c.id}</p>
      {count > 1 && (
        <div className="notice">
          {count}개 배치에서 공유합니다. 유형 변경 시 독립 복사할 수 있습니다.
        </div>
      )}
      <button className="galleryTrigger" aria-label="차트 유형 변경" onClick={() => gallery(count)}>
        {c.graph ? <GraphIcon g={c.graph} /> : <Thumbnail type={c.type as Kind} />}
        {c.graph ? graphs[c.graph] : types[c.type]}<span>유형 변경 ›</span>
      </button>
      {field(
        '제목',
        c.title,
        (title) => update({ title }),
        'text',
        metrics[c.metric] || '차트 제목',
      )}
      {pick('데이터셋', c.dataset, sets, (k) => {
        try {
          const next = newChart(c.type, s.datasets[k], k, c.id)
          if (
            !conditions.length ||
            confirm('데이터셋을 바꾸면 기존 고정 조건이 초기화됩니다. 계속할까요?')
          )
            chart({
              ...next,
              title: c.title,
              style: c.style,
              preset: c.preset,
              format: c.format,
              decimals: c.decimals,
              comparison: c.comparison,
              comparisonMode: c.comparisonMode,
            })
        } catch (e) {
          alert((e as Error).message)
        }
      })}
      <FieldEditor
        key={[c.id, c.type, c.dataset].join('/')}
        d={d}
        value={readFields(c)}
        current={c}
        limits={{
          sums: s.sumMetrics?.[c.dataset],
          compare: panels.some((i) => i.box.chart === c.id && i.box.compareTo),
        }}
        change={(m) => chart(applyFields(c, m).next)}
        dragging={dragging}
      />
      {card && (
        <>
          {pick(
            '비교',
            c.comparison ? c.comparisonMode || 'relative' : '',
            { '': '표시 안 함', relative: '직전 기간 증감률', points: '퍼센트포인트 차이' },
            (v) =>
              update({
                comparison: v ? 'previous_period' : '',
                comparisonMode: v === 'points' ? v : '',
              }),
          )}
          {pick('숫자 형식', c.format, formats, (format) => update({ format }))}
          {field(
            '소수 자릿수',
            c.decimals,
            (v) =>
              update({ decimals: v === '' ? null : Math.max(0, Math.min(12, Math.floor(+v))) }),
            'number',
            '자동',
          )}
        </>
      )}
      {line && flag('나머지 합산', c.other, (other) => update({ other }))}
      {!card &&
        field(
          '최근 일수',
          c.timeRange?.days,
          (v) => update({ timeRange: v ? { mode: 'trailing', days: +v } : undefined }),
          'number',
          '선택 기간',
        )}
      {bar &&
        (!c.graph || normalized(c.graph)) &&
        pick(
          '비중 분모',
          c.denominator,
          {
            '': normalized(c.graph) ? '선택 지표 합계' : '일반 막대',
            ...Object.fromEntries(
              Object.entries(metrics).filter(([k]) => d.metrics[k]?.format !== 'date'),
            ),
          },
          (denominator) => update({ denominator }),
        )}
      {c.graph === 'combo' && (
        <small>첫 지표 · 왼쪽 막대 축 / 두 번째 지표 · 오른쪽 선 축</small>
      )}
      {(line || bar || c.type === 'pivot') &&
        field('상위 개수', c.topN, (v) => update({ topN: +v }), 'number', '전체')}
      {!card && !line && (
        <>
          {pick(
            '정렬 기준',
            c.sort?.field,
            {
              '': '기본값',
              ...metrics,
              ...(c.type === 'table'
                ? Object.fromEntries(c.rows.map((k) => [k, dims[k]]))
                : {}),
            },
            (field) => update({ sort: { field, direction: c.sort?.direction || 'desc' } }),
          )}
          {pick(
            '방향',
            c.sort?.direction || 'desc',
            { desc: '내림차순', asc: '오름차순' },
            (direction) =>
              update({ sort: { field: c.sort?.field || c.metrics[0], direction } }),
          )}
          {!bar && flag('합계 표시', c.showTotals, (showTotals) => update({ showTotals }))}
          {c.type === 'table' &&
            field('페이지당 행', c.pageSize, (v) => update({ pageSize: +v }), 'number', '50')}
        </>
      )}
      {(c.type === 'pivot' || c.type === 'table') && (
        <>
          <h4>조회 설정</h4>
          <TableSettings
            editor
            c={c}
            d={d}
            value={c.tableOptions || {}}
            change={(tableOptions) => update({ tableOptions })}
          />
        </>
      )}
      {!card && <DrillEditor c={c} d={d} change={(drillPath) => update({ drillPath })} />}
      <h4>고정 조건</h4>
      {conditions.map((f, i) => {
        const change = (v: Partial<typeof f>) =>
          update({ filters: conditions.map((a, j) => (j === i ? { ...a, ...v } : a)) })
        return (
          <div className="condition" key={i}>
            {pick('필드', f.field, dims, (field) => change({ field }))}
            {pick('조건', f.operator, operators, (operator) => change({ operator }))}
            {values('값', f.value, (value) => change({ value }))}
            <button onClick={() => update({ filters: conditions.filter((_, j) => i !== j) })}>
              조건 삭제
            </button>
          </div>
        )
      })}
      <button
        onClick={() =>
          update({
            filters: [
              ...conditions,
              { field: Object.keys(dims)[0], operator: 'eq', value: [] },
            ],
          })
        }
      >
        ＋ 조건 추가
      </button>
    </>
  )
}

function Appearance({
  draft,
  c,
  commit,
  chart,
}: {
  draft: Draft
  c: Definition
  commit: Props['commit']
  chart: Props['chart']
}) {
  const [shared, edit] = useState(false)
  const [name, rename] = useState('')
  const presets = draft.presets || {}
  const id = c.preset || ''
  const common = !!id && shared
  const current = common ? presets[id] || {} : c.style || {}
  const effective = common ? current : resolvedChart(c, presets).style || {}
  function save(style: Partial<Definition['style']>, key = id) {
    if (common || key !== id) {
      commit({
        ...draft,
        presets: { ...presets, [key]: style },
        charts: { ...draft.charts, [c.id]: { ...c, preset: key } },
      })
    } else chart({ ...c, style: style as Definition['style'] })
  }
  const card = c.type === 'scorecard',
    plot = c.type === 'line' || c.type === 'bar'
  const fields = [
    'titleSize',
    ...(!plot ? ['valueSize'] : []),
    ...(card ? ['comparisonSize'] : []),
    'padding',
    ...(!plot ? ['color'] : []),
    'background',
  ] as (keyof Definition['style'])[]
  const titles = {
    titleSize: '제목 크기',
    valueSize: card ? '숫자 크기' : '본문 크기',
    comparisonSize: '비교 크기',
    padding: '안쪽 여백',
    color: '글자색',
    background: '배경색',
  }
  return (
    <>
      {pick(
        '스타일 프리셋',
        id,
        { '': '사용 안 함', ...Object.fromEntries(Object.keys(presets).map((k) => [k, k])) },
        (preset) => {
          edit(false)
          chart({ ...c, preset: preset || undefined })
        },
      )}
      <div className="tools">
        {field('새 프리셋 이름', name, rename)}
        <button
          disabled={!name.trim() || Object.hasOwn(presets, name.trim())}
          onClick={() => {
            save({ ...effective }, name.trim())
            rename('')
            edit(true)
          }}
        >
          프리셋 만들기
        </button>
      </div>
      {id && (
        <>
          <div className="tools">
            <button aria-pressed={!shared} onClick={() => edit(false)}>
              개별 설정
            </button>
            <button aria-pressed={shared} onClick={() => edit(true)}>
              공통 설정
            </button>
          </div>
          <p>
            {common
              ? '이 대시보드에서 같은 프리셋을 쓰는 차트에 반영됩니다.'
              : '개별 값이 우선합니다. 초기화하면 공통 값을 사용합니다.'}
          </p>
        </>
      )}
      <button onClick={() => save({})}>
        {common ? '공통 설정 전체 초기화' : '개별 설정 전체 초기화'}
      </button>
      {fields.map((k) => {
        const color = k === 'color' || k === 'background'
        const fallback = k === 'color' ? '#353943' : card ? '#eceff8' : '#ffffff'
        const reset = () => {
          const next = { ...current }
          delete next[k]
          save(next)
        }
        return (
          <div key={k} className="styleField">
            {field(
              titles[k],
              color
                ? /^#[a-f0-9]{6}$/i.test(String(effective[k]))
                  ? effective[k]!
                  : fallback
                : (effective[k] ?? ''),
              (v) => (v === '' ? reset() : save({ ...current, [k]: color ? v : +v })),
              color ? 'color' : 'number',
              '기본값',
            )}
            <button
              disabled={current[k] == null}
              aria-label={titles[k] + ' 초기화'}
              onClick={reset}
            >
              초기화
            </button>
          </div>
        )
      })}
    </>
  )
}

function Series({
  c,
  metrics,
  update,
}: {
  c: Definition
  metrics: Options
  update: (v: Partial<Definition>) => void
}) {
  const [name, set] = useState('')
  const colors = c.seriesColors || {}
  const line = c.type === 'line' || circular(c.graph)
  const keys = line ? Object.keys(colors) : c.metrics
  const change = (k: string, color?: string) => {
    const next = { ...colors }
    if (color) next[k] = color
    else delete next[k]
    update({ seriesColors: next })
  }
  return (
    <>
      <h4>시리즈 색상</h4>
      {line && (
        <div className="tools">
          {field('시리즈 이름', name, set, 'text', '범례에 표시되는 이름')}
          <button
            disabled={!name.trim() || Object.hasOwn(colors, name.trim())}
            onClick={() => {
              change(name.trim(), seriesColor(c, name.trim()))
              set('')
            }}
          >
            추가
          </button>
        </div>
      )}
      {keys.map((k) => (
        <div key={k} className="styleField">
          {field(line ? k : metrics[k], seriesColor(c, k), (v) => change(k, v), 'color')}
          <button disabled={!Object.hasOwn(colors, k)} onClick={() => change(k)}>
            초기화
          </button>
        </div>
      ))}
    </>
  )
}

function Columns({
  d,
  c,
  names,
  update,
}: {
  c: Definition
  d: Dataset
  names: Options
  update: (v: Partial<Definition>) => void
}) {
  const [selected, select] = useState('')
  const [sample, setSample] = useState<string>()
  const [sum, setSum] = useState(false)
  const fields = styleFields(c)
  const table = c.type === 'table' || c.type === 'pivot'
  const k = fields.includes(selected) ? selected : fields[0]
  if (!k) return null
  const numeric = !!d.metrics[k] && d.metrics[k].format !== 'date'
  const example = sample ?? (numeric ? '-12345678.9' : '2026-12-24')
  const kind = numeric
    ? (c.type === 'scorecard'
        ? c.format || d.metrics[k].format
        : c.type === 'line'
          ? c.tooltipFormat
          : c.type === 'bar'
            ? c.denominator || normalized(c.graph)
              ? 'percent'
              : d.metrics[k].format
            : d.metrics[k].format) || 'number'
    : c.type === 'line' && c.xFormat === 'MM/DD'
      ? 'md'
      : 'text'
  const v = c.columnStyles?.[k] || {},
    rules = v.rules || []
  const change = (patch: ColumnStyle) =>
    update({ columnStyles: { ...c.columnStyles, [k]: { ...v, ...patch } } })
  return (
    <>
      <h4>{table ? '열 서식' : '표시 형식'}</h4>
      {pick('대상 열', k, Object.fromEntries(fields.map((f) => [f, names[f]])), (key) => {
        select(key)
        setSample(undefined)
        setSum(false)
      })}
      <div
        className="formatPreview"
        style={{
          background: c.style?.background,
          color: c.style?.color,
          padding: c.style?.padding ?? 10,
        }}
      >
        <span style={{ fontSize: c.style?.titleSize || 13 }}>{names[k]}</span>
        <output style={{ fontSize: c.style?.valueSize || 18, ...cellStyle(v, example, sum) }}>
          {format(example, kind, c.decimals, v, '—')}
        </output>
      </div>
      {field('미리보기 값', example, setSample)}
      {table && numeric && flag('합계 미리보기', sum, setSum)}
      {pick(
        '표시 형식',
        v.format || '',
        numeric
          ? { ...formats, man: '만 단위', eok: '억 단위', points: '퍼센트포인트' }
          : {
              '': '기본값',
              date: '연-월-일',
              ym: '연-월',
              ymd: '연. 월. 일.',
              weekday: '연. 월. 일. (요일)',
              md: '월/일',
            },
        (format) => change({ format }),
      )}
      {numeric && (
        <>
          {field(
            '소수 자릿수',
            v.decimals ?? '',
            (s) =>
              change({
                decimals: s === '' ? undefined : Math.min(12, Math.max(0, Math.floor(+s))),
              }),
            'number',
            '자동',
          )}
          {flag('천 단위 구분', !v.ungrouped, (on) => change({ ungrouped: !on }))}
          {flag('음수 괄호 표시', !!v.parentheses, (parentheses) => change({ parentheses }))}
          {flag('0 대체 표시', v.zero != null, (on) => change({ zero: on ? '—' : undefined }))}
          {v.zero != null && field('0 표시', v.zero, (zero) => change({ zero }))}
        </>
      )}
      {flag('빈 값 대체 표시', v.empty != null, (on) =>
        change({ empty: on ? '—' : undefined }),
      )}
      {v.empty != null && field('빈 값 표시', v.empty, (empty) => change({ empty }))}
      <button
        onClick={() => {
          const columnStyles = { ...c.columnStyles },
            heatmap = { ...c.heatmap }
          delete columnStyles[k]
          delete heatmap[k]
          update({ columnStyles, heatmap })
        }}
      >
        필드 서식 초기화
      </button>
      {(table || c.type === 'scorecard') && (
        <>
          {(['background', 'textColor'] as const).map((prop) => (
            <div className="styleField" key={prop}>
              {field(
                prop === 'background' ? '필드 배경색' : '필드 글자색',
                v[prop] || (prop === 'background' ? '#ffffff' : '#353943'),
                (color) => change({ [prop]: color }),
                'color',
              )}
              <button disabled={!v[prop]} onClick={() => change({ [prop]: undefined })}>
                초기화
              </button>
            </div>
          ))}
          {table && (
            <>
              {pick(
                '가로 정렬',
                v.align || '',
                { '': '기본값', left: '왼쪽', center: '가운데', right: '오른쪽' },
                (align) => change({ align: align as ColumnStyle['align'] }),
              )}
              {c.type === 'table' &&
                field(
                  '열 너비 (px)',
                  v.width || '',
                  (value) => change({ width: Math.max(0, Math.floor(+value)) || undefined }),
                  'number',
                  '자동',
                )}
              {flag('줄바꿈', !!v.wrap, (wrap) => change({ wrap }))}
              {(c.metrics.includes(k) || c.tableOptions?.optionalMetrics?.includes(k)) && (
                <>
                  {flag('열 합계 표시', !v.hideTotal, (on) => change({ hideTotal: !on }))}
                  {c.type === 'pivot' && (
                    <>
                      {flag('히트맵', !!c.heatmap?.[k], (on) => {
                        const heatmap = { ...c.heatmap }
                        if (on) heatmap[k] = '#acdaff'
                        else delete heatmap[k]
                        update({ heatmap })
                      })}
                      {c.heatmap?.[k] && (
                        <>
                          <div className="tools">
                            {field(
                              '히트맵 최솟값',
                              v.heatMin ?? '',
                              (x) => change({ heatMin: x === '' ? undefined : +x }),
                              'number',
                              '자동',
                            )}
                            {field(
                              '히트맵 최댓값',
                              v.heatMax ?? '',
                              (x) => change({ heatMax: x === '' ? undefined : +x }),
                              'number',
                              '자동',
                            )}
                          </div>
                          {v.heatMin != null && v.heatMax != null && v.heatMin >= v.heatMax && (
                            <p role="alert">최댓값을 최솟값보다 크게 입력하세요.</p>
                          )}
                        </>
                      )}
                      {c.heatmap?.[k] &&
                        field(
                          '색상',
                          c.heatmap[k],
                          (color) => update({ heatmap: { ...c.heatmap, [k]: color } }),
                          'color',
                        )}
                    </>
                  )}
                </>
              )}
            </>
          )}
          <h4>조건부 서식</h4>
          <p>
            위에서부터 처음 일치한 조건을 적용합니다. 합계는 합계 적용을 선택한 규칙만
            사용합니다.
          </p>
          {rules.map((r, i) => {
            const patch = (a: Partial<typeof r>) =>
              change({ rules: rules.map((o, j) => (i === j ? { ...o, ...a } : o)) })
            return (
              <div className="condition" key={i}>
                {pick(
                  '조건',
                  r.operator,
                  {
                    eq: '일치',
                    contains: '포함',
                    starts: '시작 문자',
                    ends: '끝 문자',
                    between: '범위 (양끝 포함)',
                    empty: '빈 값',
                    lt: '미만',
                    lte: '이하',
                    gt: '초과',
                    gte: '이상',
                  },
                  (operator) =>
                    patch({
                      operator: operator as typeof r.operator,
                      upper: operator === 'between' ? r.upper || r.value : undefined,
                    }),
                )}
                <div className="tools">
                  {r.operator !== 'empty' &&
                    field('기준값', r.value, (value) => patch({ value }))}
                  {r.operator === 'between' &&
                    field('최댓값', r.upper || '', (upper) => patch({ upper }))}
                  {field('셀 배경색', r.color, (color) => patch({ color }), 'color')}
                </div>
                {flag('글자색 지정', !!r.textColor, (on) =>
                  patch({ textColor: on ? '#212121' : undefined }),
                )}
                {r.textColor &&
                  field(
                    '규칙 글자색',
                    r.textColor,
                    (textColor) => patch({ textColor }),
                    'color',
                  )}
                {table && (
                  <>
                    {flag('행 전체 강조', !!r.row, (row) => patch({ row }))}
                    {flag('합계 적용', !!r.totals, (totals) => patch({ totals }))}
                  </>
                )}
                {[-1, 1].map((offset) => (
                  <button
                    key={offset}
                    disabled={!rules[i + offset]}
                    onClick={() => {
                      const next = [...rules]
                      next.splice(i, 1)
                      next.splice(i + offset, 0, r)
                      change({ rules: next })
                    }}
                  >
                    {offset < 0 ? '↑ 위로' : '↓ 아래로'}
                  </button>
                ))}
                <button onClick={() => change({ rules: rules.filter((_, j) => i !== j) })}>
                  규칙 삭제
                </button>
              </div>
            )
          })}
          <button
            onClick={() =>
              change({ rules: [...rules, { operator: 'lte', value: '0', color: '#ffd4ce' }] })
            }
          >
            ＋ 규칙 추가
          </button>
          <button disabled={!rules.length} onClick={() => change({ rules: [] })}>
            규칙 초기화
          </button>
        </>
      )}
    </>
  )
}
