import type { Draft, Item, Session } from './model'
import { actions, arrange, styleCards, revise, type Arrange } from './canvas'

type Props = {
  draft: Draft
  list: Item[]
  session: Session
  commit: (next: Draft) => void
  duplicate: () => void
  remove: () => void
}
export function SelectionTools({ draft, list, session, commit, duplicate, remove }: Props) {
  const canvas = session.resolved.canvas
  const cards = list.filter((i) => i.box.chart && draft.charts[i.box.chart].type === 'scorecard')
  const texts = list.filter((i) => i.kind === 'texts')
  const shared = cards.some((i) => {
    const id = i.box.chart!
    return (
      (session.usage[id] || 0) > session.resolved.panels.filter((p) => p.chart === id).length ||
      draft.items.some((a) => a.box.chart === id && !list.includes(a))
    )
  })
  function edit(action: Arrange) {
    commit(arrange(draft, list, action, canvas))
  }
  return (
    <>
      <div className="actions">
        <button
          disabled={list.some((i) => i.kind === 'datePicker')}
          onClick={() => {
            const group = crypto.randomUUID()
            commit(revise(draft, list, () => ({ group })))
          }}
        >
          그룹화
        </button>
        <button
          disabled={!list.some((i) => i.box.group)}
          onClick={() => commit(revise(draft, list, () => ({ group: undefined })))}
        >
          해제
        </button>
        <button onClick={duplicate}>복제</button>
        <button onClick={remove}>삭제</button>
      </div>
      <h4>정렬</h4>
      <div className="align">
        {(Object.keys(actions) as Arrange[]).map((a) => (
          <button
            key={a}
            disabled={list.length < 3 && ['horizontal', 'vertical'].includes(a)}
            onClick={() => edit(a)}
          >
            {actions[a]}
          </button>
        ))}
      </div>
      <p>크기 통일은 첫 번째 선택을 기준으로 합니다.</p>
      {cards.length > 0 && (
        <>
          <h4>스코어카드 스타일 · {cards.length}개</h4>
          {shared && <div className="notice">선택 밖에서 공유하는 차트에도 스타일이 적용됩니다.</div>}
          <div className="tools">
            {(
              ['valueSize', 'titleSize', 'comparisonSize', 'padding', 'color', 'background'] as const
            ).map((field, n) => {
              const values = cards.map((i) => draft.charts[i.box.chart!].style?.[field])
              const same = values.every((v) => v === values[0])
              return (
                <label key={field}>
                  {['숫자 크기', '제목 크기', '비교 크기', '안쪽 여백', '글자색', '배경색'][n]}
                  <input
                    type={n < 4 ? 'number' : 'text'}
                    min={0}
                    placeholder={same ? '기본값' : '혼합'}
                    value={same ? (values[0] ?? '') : ''}
                    onChange={(e) =>
                      commit(
                        styleCards(draft, cards, {
                          [field]:
                            n < 4
                              ? e.target.value
                                ? Math.max(0, Math.floor(+e.target.value))
                                : undefined
                              : e.target.value,
                        }),
                      )
                    }
                  />
                </label>
              )
            })}
          </div>
        </>
      )}
      {texts.length > 0 && (
        <>
          <h4>텍스트 스타일 · {texts.length}개</h4>
          <div className="tools">
            <label>
              글자 크기
              <input
                type="number"
                min="1"
                value={
                  texts.every((i) => i.box.size === texts[0].box.size) ? (texts[0].box.size ?? '') : ''
                }
                onChange={(e) =>
                  commit(
                    revise(draft, texts, () => ({
                      size: e.target.value ? Math.max(1, Math.floor(+e.target.value)) : undefined,
                    })),
                  )
                }
              />
            </label>
            <label>
              글자색
              <input
                type="color"
                value={texts[0].box.color || '#28326a'}
                onChange={(e) => commit(revise(draft, texts, () => ({ color: e.target.value })))}
              />
            </label>
          </div>
        </>
      )}
    </>
  )
}
