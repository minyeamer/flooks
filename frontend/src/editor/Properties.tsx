import type { Definition, Dataset } from '../types'
import { fresh, key, type Draft, type Item, type Session } from './model'

export function newChart(type: string, d: Dataset, dataset: string, id: string) {
  const [first, second] = Object.keys(d.dimensions)
  const metric = Object.keys(d.metrics || {})[0]
  const x = d.dateField,
    series = Object.keys(d.dimensions).find((k) => k !== x)
  if (!metric) throw Error('등록된 지표가 없습니다.')
  if ((type === 'line' || type === 'pivot') && !second) throw Error('두 개 이상의 차원이 필요합니다.')
  const options: Record<string, object> = {
    scorecard: { metric, comparison: 'previous_period' },
    line: { x, series, y: metric, xFormat: 'MM/DD', yFormat: 'compact_ko', legend: { position: 'top' } },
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
        Object.keys(s.datasets[k].dimensions).length >=
          (type === 'line' || type === 'pivot' ? 2 : 1) &&
        Object.keys(s.datasets[k].metrics || {}).length > 0 &&
        draft.items.every(
          (i) => i.kind !== 'filters' || i.box.scope?.length || s.datasets[k].dimensions[i.box.field!],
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
  const item: Item = { key: key(), kind: 'panels', box }
  const charts = { ...draft.charts }
  if (type === 'texts') {
    item.kind = 'texts'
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
  } else {
    const id = fresh(type, { ...charts, ...s.usage })
    charts[id] = newChart(type, d, dataset, id)
    box.chart = id
    if (type !== 'scorecard') {
      box.width = Math.min(460, canvas.width - 12)
      box.height = Math.min(260, canvas.height - 12)
    }
  }
  return { charts, items: [...draft.items, item] }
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
      <input type={type} value={value ?? ''} placeholder={hint} onChange={(e) => set(e.target.value)} />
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
function list(label: string, values: string[], options: Options, update: (v: string[]) => void) {
  const available = Object.fromEntries(Object.entries(options).filter(([k]) => !values.includes(k)))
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
  session: Session
  draft: Draft
  item: Item
  patch: (v: Partial<Item['box']>) => void
  chart: (v: Definition) => void
}
export function Properties({ session: s, draft, item, patch, chart }: Props) {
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
  if (item.kind === 'datePicker') return <p>조회 기간은 보기 모드에서 선택합니다.</p>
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
    (s.usage[c.id] || 0) -
    s.resolved.panels.filter((p) => p.chart === c.id).length +
    panels.filter((i) => i.box.chart === c.id).length
  const style = c.style || {}
  const design = (v: Partial<Definition['style']>) => update({ style: { ...style, ...v } })
  const conditions = c.filters || []
  const line = c.type === 'line',
    bar = c.type === 'bar',
    card = c.type === 'scorecard'
  return (
    <>
      <p>{c.id}</p>
      {count > 1 && (
        <div className="notice">{count}개 배치에서 공유합니다. 별도로 수정하려면 복제하세요.</div>
      )}
      {field('제목', c.title, (title) => update({ title }), 'text', metrics[c.metric] || '차트 제목')}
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
              format: c.format,
              decimals: c.decimals,
              comparison: c.comparison,
              comparisonMode: c.comparisonMode,
            })
        } catch (e) {
          alert((e as Error).message)
        }
      })}
      {card && (
        <>
          {pick('지표', c.metric, metrics, (metric) => update({ metric }))}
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
            (v) => update({ decimals: v === '' ? null : Math.max(0, Math.min(12, Math.floor(+v))) }),
            'number',
            '자동',
          )}
          <h4>스타일</h4>
          <div className="tools">
            {field('제목 크기', style.titleSize, (v) => design({ titleSize: +v }), 'number', '14')}
            {field('숫자 크기', style.valueSize, (v) => design({ valueSize: +v }), 'number', '28')}
            {field(
              '비교 크기',
              style.comparisonSize,
              (v) => design({ comparisonSize: +v }),
              'number',
              '13',
            )}
            {field(
              '안쪽 여백',
              style.padding,
              (v) => design({ padding: v === '' ? null : +v }),
              'number',
              '10',
            )}
            {field('글자색', style.color || '#353943', (color) => design({ color }), 'color')}
            {field(
              '배경색',
              style.background || '#eceff8',
              (background) => design({ background }),
              'color',
            )}
          </div>
        </>
      )}
      {(line || bar) && (
        <>
          {pick('가로축', c.x, dims, (x) => update({ x }))}
          {pick('범례 위치', c.legend?.position || 'top', { top: '위', bottom: '아래' }, (position) =>
            update({ legend: { position } }),
          )}
        </>
      )}
      {line && (
        <>
          {pick('시리즈', c.series, dims, (series) => update({ series }))}
          {pick('세로축', c.y, metrics, (y) => update({ y }))}
          {pick('세로축 형식', c.yFormat, formats, (yFormat) => update({ yFormat }))}
          {pick('툴팁', c.tooltipFormat, formats, (tooltipFormat) => update({ tooltipFormat }))}
          {flag('월/일 표시', c.xFormat === 'MM/DD', (v) => update({ xFormat: v ? 'MM/DD' : '' }))}
          {flag('나머지 합산', c.other, (other) => update({ other }))}
          {field(
            '최근 일수',
            c.timeRange?.days,
            (v) => update({ timeRange: v ? { mode: 'trailing', days: +v } : undefined }),
            'number',
            '선택 기간',
          )}
        </>
      )}
      {bar &&
        pick('비중 분모', c.denominator, { '': '일반 막대', ...metrics }, (denominator) =>
          update({ denominator }),
        )}
      {(line || bar || c.type === 'pivot') &&
        field('상위 개수', c.topN, (v) => update({ topN: +v }), 'number', '전체')}
      {!card && !line && (
        <>
          {!bar && list('행', c.rows, dims, (rows) => update({ rows }))}
          {c.type === 'pivot' && list('열', c.columns, dims, (columns) => update({ columns }))}
          {list('지표', c.metrics, metrics, (metrics) => update({ metrics }))}
          {pick('정렬 지표', c.sort?.field, { '': '기본값', ...metrics }, (field) =>
            update({ sort: { field, direction: c.sort?.direction || 'desc' } }),
          )}
          {pick(
            '방향',
            c.sort?.direction || 'desc',
            { desc: '내림차순', asc: '오름차순' },
            (direction) => update({ sort: { field: c.sort?.field || c.metrics[0], direction } }),
          )}
          {!bar && flag('합계 표시', c.showTotals, (showTotals) => update({ showTotals }))}
          {c.type === 'table' &&
            field('페이지당 행', c.pageSize, (v) => update({ pageSize: +v }), 'number', '50')}
          {c.type === 'pivot' &&
            c.metrics.map((k) => (
              <div key={k}>
                {flag(metrics[k] + ' 히트맵', !!c.heatmap?.[k], (on) => {
                  const heatmap = { ...c.heatmap }
                  if (on) heatmap[k] = '#acdaff'
                  else delete heatmap[k]
                  update({ heatmap })
                })}
                {c.heatmap?.[k] &&
                  field(
                    '색상',
                    c.heatmap[k],
                    (v) => update({ heatmap: { ...c.heatmap, [k]: v } }),
                    'color',
                  )}
              </div>
            ))}
        </>
      )}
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
            filters: [...conditions, { field: Object.keys(dims)[0], operator: 'eq', value: [] }],
          })
        }
      >
        ＋ 조건 추가
      </button>
    </>
  )
}
