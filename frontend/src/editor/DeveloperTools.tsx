import { useEffect, useRef, useState } from 'react'
import type { Selection } from '../types'
import { api } from '../api'
import { serialize, operations, fresh, type Draft, type Item, type Session } from './model'
import { element, update, changes, suggestions, snippet, languages } from './developer'
import './developer.css'

type Props = {
  session: Session
  draft: Draft
  item: Item
  selection: Selection
  close: () => void
  apply: (next: Draft) => void
}
type Report = {
  sql: string
  parameters: { name: string; type: string }[]
  execution?: { source: string; elapsedMs: number; rows: number; bytes: number | null }
}

export default function DeveloperTools({
  session,
  draft,
  item,
  selection,
  close,
  apply,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const original = element(item, draft)
  const initial = JSON.stringify(original, null, 2)
  const [text, setText] = useState(initial)
  const [words, setWords] = useState<string[]>([])
  const [matches, offer] = useState<string[]>([])
  const [tab, show] = useState('변경 사항')
  const [lang, language] = useState(languages[0])
  const [busy, setBusy] = useState(false)
  const [valid, validated] = useState(false)
  const [message, notify] = useState('')
  const [report, display] = useState<Report>()
  const id = item.box.chart

  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    api<{ components: { schemas: Parameters<typeof suggestions>[0] } }>('openapi.json')
      .then((spec) =>
        setWords(suggestions(spec.components.schemas, item.kind, session.datasets)),
      )
      .catch(() => notify('자동완성 목록을 불러올 수 없습니다.'))
    return () => el.close()
  }, [item.kind, session])

  function edit(value: string) {
    setText(value)
    validated(false)
    display(undefined)
    notify('')
    offer([])
  }
  function suggest(input: HTMLTextAreaElement, force = false) {
    const prefix = input.value.slice(0, input.selectionStart).match(/"([\w]*)$/)?.[1]
    offer(
      prefix || force
        ? words.filter((w) => w.startsWith(prefix ?? '') && w !== prefix).slice(0, 6)
        : [],
    )
  }
  function insert(word: string) {
    const el = editor.current!
    const left = text.slice(0, el.selectionStart)
    const right = text.slice(el.selectionEnd).replace(/^\w*"/, '')
    const before = left.replace(/"\w*$/, '') + JSON.stringify(word)
    edit(before + right)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(before.length, before.length)
    })
  }
  function cancel() {
    if (!busy && (text === initial || confirm('적용하지 않은 JSON 변경을 버릴까요?'))) close()
  }

  let next: Draft | undefined,
    problem = ''
  try {
    next = update(text, item, draft)
  } catch (e) {
    problem = (e as Error).message
  }
  const ops = next ? operations(session, serialize(session, next)) : []
  async function check(action: 'validate' | 'apply' | 'sql' | 'run') {
    if (!next) return
    setBusy(true)
    notify('')
    validated(false)
    const inspect = action === 'sql' || action === 'run'
    if (inspect) {
      show('SQL')
      display(undefined)
    }
    try {
      const result = await api<Report>(inspect ? 'validate?inspect=' + action : 'validate', {
        revision: session.document.revision,
        operations: ops,
        ...(inspect
          ? {
              preview: { ...selection, dashboard: session.document.dashboard.id, charts: [id] },
            }
          : {}),
      })
      if (inspect) display(result)
      validated(true)
      notify('검증 완료')
      if (action === 'apply') apply(next)
    } catch (e) {
      notify((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const path = id ? 'charts' : 'validate'
  const code =
    valid && next
      ? snippet(
          location.origin,
          path,
          id ? { ...next.charts[id], id: fresh(id, draft.charts) } : { operations: ops },
          lang,
        )
      : ''
  const stats = report?.execution
  return (
    <dialog
      className="devTools"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <div className="devRow">
        <strong>개발자 도구</strong>
        <code>{id || item.box.id || item.kind}</code>
        <button disabled={busy} onClick={cancel}>
          닫기
        </button>
      </div>
      <div className="devSplit">
        <div>
          <div className="devRow">
            <b>요소 JSON</b>
            <small>Ctrl + Space 자동완성 · Tab 입력</small>
          </div>
          <textarea
            aria-label="요소 JSON"
            ref={editor}
            spellCheck={false}
            readOnly={busy}
            value={text}
            onChange={(e) => {
              edit(e.target.value)
              suggest(e.target)
            }}
            onClick={() => offer([])}
            onKeyDown={(e) => {
              if (busy) return
              if (e.ctrlKey && e.code === 'Space') {
                e.preventDefault()
                suggest(e.currentTarget, true)
              } else if (e.key === 'Tab' && matches.length) {
                e.preventDefault()
                insert(matches[0])
              } else offer([])
            }}
          />
          <div className="devWords">
            {matches.map((w) => (
              <button key={w} onClick={() => insert(w)}>
                {w}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="devRow">
            {['변경 사항', ...(id ? ['SQL'] : []), 'API 요청'].map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                onClick={() => {
                  show(t)
                  notify('')
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {tab === '변경 사항' && (
            <>
              <small>
                선택 요소의 원본과 비교합니다. JSON과 변경 내역에 실제 값이 포함될 수 있습니다.
              </small>
              <pre>
                {next
                  ? changes(
                      original,
                      element(next.items.find((i) => i.key === item.key)!, next),
                    ).join('\n\n') || '변경 사항 없음'
                  : problem}
              </pre>
            </>
          )}
          {tab === 'SQL' && (
            <>
              <small>
                현재 조회 조건을 사용합니다. 원본 SQL과 복합 수식, 파라미터 값은 숨깁니다. 실행
                시 BigQuery 비용이 발생할 수 있습니다.
              </small>
              <div className="devRow">
                <button disabled={busy || !next} onClick={() => check('sql')}>
                  SQL 생성
                </button>
                <button disabled={busy || !next} onClick={() => check('run')}>
                  실행 정보 조회
                </button>
              </div>
              {stats && (
                <b>
                  {stats.source} · {stats.elapsedMs} ms · {stats.rows}행 ·{' '}
                  {stats.bytes === null ? '처리량 미제공' : stats.bytes.toLocaleString() + ' B'}
                </b>
              )}
              {report && (
                <pre>
                  {report.sql +
                    '\n\n' +
                    report.parameters.map((p) => '@' + p.name + '  ' + p.type).join('\n')}
                </pre>
              )}
            </>
          )}
          {tab === 'API 요청' && (
            <>
              <small>
                {id
                  ? '새 ID로 차트를 생성합니다. 배치는 포함하지 않습니다.'
                  : '전체 초안 변경을 검증합니다.'}{' '}
                숨긴 값(&lt;hidden&gt;)을 교체하고 공유 전 식별자를 확인하세요.
              </small>
              <code>POST /api/v1/{path}</code>
              {!valid ? (
                <small>먼저 JSON을 검증하세요.</small>
              ) : (
                <>
                  <div className="devRow">
                    {languages.map((l) => (
                      <button key={l} aria-pressed={l === lang} onClick={() => language(l)}>
                        {l}
                      </button>
                    ))}
                    <button
                      onClick={() =>
                        navigator.clipboard.writeText(code).then(
                          () => notify('복사 완료'),
                          () => notify('직접 선택해 복사하세요.'),
                        )
                      }
                    >
                      복사
                    </button>
                  </div>
                  <pre>{code}</pre>
                </>
              )}
            </>
          )}
        </div>
      </div>
      <div className="devRow">
        <span role="status">
          {busy ? '처리 중…' : problem || message || '적용 후 캔버스에서 저장하세요.'}
        </span>
        <button disabled={busy || !next} onClick={() => check('validate')}>
          JSON 검증
        </button>
        <button disabled={busy || !next} className="devApply" onClick={() => check('apply')}>
          캔버스에 적용
        </button>
      </div>
    </dialog>
  )
}
