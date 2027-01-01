import type { Board, Library, ReportBinding } from './library'
import type { Definition } from '../types'

export function conditionBoards(lib: Library, rows: { id: string; label?: string }[]) {
  const entries = new Map(lib.entries.map((e) => [e.key, e]))
  return rows.map(({ id, label }) => {
    const d = entries.get('dashboard/' + id)?.data as Board
    const chart = entries.get('chart/' + d?.panels?.[0]?.chart)?.data as Definition | undefined
    const options = [
      {
        key: 'period',
        name: d?.datePicker?.single ? '기준일 · 단일 날짜' : '조회 기간 · 범위',
        type: d?.datePicker?.single ? 'single' : 'range',
      },
      ...(d?.filters || []).map((f) => {
        const dim = lib.datasets[f.dataset || chart?.dataset || '']?.dimensions?.[f.field]
        const op = f.operator || (f.type === 'text' ? 'eq' : 'in')
        return {
          key: 'filter:' + f.id,
          name: (dim?.label || f.field) + ' · ' + f.id,
          type: [f.type, op, dim?.type || 'string'].join('/'),
        }
      }),
    ]
    return { id, name: label || d?.title || id, options }
  })
}
type Boards = ReturnType<typeof conditionBoards>
export function bindingErrors(boards: Boards, bindings: ReportBinding[]) {
  const used = new Set<string>()
  const labels = new Set<string>()
  return bindings.map(({ targets, label }) => {
    const types = new Set<string>()
    if (!label.trim() || labels.has(label.trim())) return '서로 다른 조건 이름을 입력하세요.'
    labels.add(label.trim())
    for (const b of boards) {
      const key = targets[b.id]
      if (!key) continue
      const field = b.options.find((o) => o.key === key)
      if (!field) return '연결할 필드를 다시 선택하세요.'
      if (used.has(b.id + ':' + key)) return b.name + '에서 이미 연결한 필드입니다.'
      used.add(b.id + ':' + key)
      types.add(field.type)
    }
    if (Object.keys(targets).length < 2)
      return '두 개 이상의 대시보드에서 연결할 필드를 선택하세요.'
    if (types.size > 1) return '날짜 범위 또는 필터 유형, 연산자, 데이터 형식이 서로 다릅니다.'
    return ''
  })
}
export default function ReportBindings({
  boards,
  bindings,
  set,
  errors,
  editable,
}: {
  boards: Boards
  bindings: ReportBinding[]
  set: (v: ReportBinding[]) => void
  errors: string[]
  editable: boolean
}) {
  function change(i: number, patch: Partial<ReportBinding>) {
    set(bindings.map((b, j) => (i === j ? { ...b, ...patch } : b)))
  }
  const available = boards.filter((b) => !bindings.some((x) => x.targets[b.id] === 'period'))
  return (
    <section className="reBindings">
      <h3>공통 조건</h3>
      <small>
        대시보드를 이동할 때 연결한 기간과 필터만 이어집니다. 비교 기간은 각 대시보드에서
        계산합니다.
      </small>
      {bindings.map(({ label, targets }, i) => (
        <div className="reBinding" key={i}>
          <label>
            조건 이름
            <input
              value={label}
              placeholder="브랜드"
              onChange={(e) => change(i, { label: e.target.value })}
            />
          </label>
          {editable && (
            <button
              aria-label={label + ' 조건 삭제'}
              onClick={() => set(bindings.filter((_, j) => j !== i))}
            >
              삭제
            </button>
          )}
          <div className="reTargets">
            {boards.map(({ id, name, options }) => (
              <label key={id}>
                {name}
                <select
                  aria-label={name + ' 연결 필드'}
                  value={targets[id] || ''}
                  onChange={(e) => {
                    const next = { ...targets }
                    if (e.target.value) next[id] = e.target.value
                    else delete next[id]
                    change(i, { targets: next })
                  }}
                >
                  <option value="">연결 안 함</option>
                  {options.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {errors[i] && <small role="alert">{errors[i]}</small>}
        </div>
      ))}
      {editable &&
        (boards.length < 2 ? (
          <small>대시보드를 두 개 이상 추가하면 연결할 수 있습니다.</small>
        ) : (
          <div className="reLine">
            <button
              disabled={available.length < 2}
              onClick={() =>
                set([
                  ...bindings,
                  {
                    label: '조회 기간',
                    targets: Object.fromEntries(available.map((b) => [b.id, 'period'])),
                  },
                ])
              }
            >
              ＋ 기간 연결
            </button>
            <button onClick={() => set([...bindings, { label: '', targets: {} }])}>
              ＋ 필터 연결
            </button>
          </div>
        ))}
    </section>
  )
}
