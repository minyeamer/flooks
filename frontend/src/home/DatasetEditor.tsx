import { useEffect, useState, useRef } from 'react'
import { link, type Entry } from './library'
import {
  fromSource,
  importFields,
  serialize,
  type FieldRow,
  type Column,
  type Source,
} from './datasetModel'
import './dataset.css'

type Preview = { schema: Column[]; bytes: number; rows?: Record<string, unknown>[] }
type Props = {
  owner?: string
  entry?: Entry
  suggested: string
  token: string
  revision: string
  references: Entry[]
  busy: boolean
  wait: (v: boolean) => void
  markChanged: () => void
}
const template = 'SELECT @start_date AS day, 1 AS amount'
const syntax =
  /((?:--|#)[^\n]*|\/\*[\s\S]*?\*\/|'[^']*'|"[^"]*"|`[^`]*`|@\w+|\b(?:select|with|from|as|where|case|when|then|else|end|and|or|not|distinct|join|left|on|group|by|order|limit|sum|count|min|max|avg|cast|unnest|between|null|true|false|union|all)\b)/gi
function Sql({ text, set }: { text: string; set: (v: string) => void }) {
  const pre = useRef<HTMLPreElement>(null)
  return (
    <div className="sqlBox">
      <pre ref={pre} aria-hidden>
        {text.split(syntax).map((s, i) =>
          i % 2 ? (
            <span
              key={i}
              className={
                s.startsWith('@')
                  ? 'param'
                  : /^[-/#]/.test(s)
                    ? 'comment'
                    : /^['"`]/.test(s)
                      ? 'literal'
                      : 'keyword'
              }
            >
              {s}
            </span>
          ) : (
            s
          ),
        )}
        {'\n'}
      </pre>
      <textarea
        aria-label="SQL"
        spellCheck={false}
        wrap="off"
        value={text}
        onChange={(e) => set(e.target.value)}
        onScroll={(e) =>
          pre.current?.scrollTo(e.currentTarget.scrollLeft, e.currentTarget.scrollTop)
        }
      />
    </div>
  )
}

function Fields({ fields, set }: { fields: FieldRow[]; set: (v: FieldRow[]) => void }) {
  const options = [
    'string',
    'number',
    'date',
    'boolean',
    'time',
    'datetime',
    'timestamp',
    'metric',
  ]
  return (
    <>
      <div className="dsScroll">
        <table>
          <thead>
            <tr>
              <th>필드 ID</th>
              <th>표시 이름</th>
              <th>차원 유형 / 지표</th>
              <th>집계</th>
              <th>계산식</th>
              <th>표시 형식</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {fields.map((f, i) => {
              function update(p: Partial<FieldRow>) {
                set(fields.map((v, j) => (i === j ? { ...v, ...p } : v)))
              }
              const agg = ['SUM', 'AVG', 'MIN', 'MAX', 'COUNT'].find(
                (k) => f.expression === k + '(`' + f.id + '`)',
              )
              return (
                <tr key={i}>
                  <td>
                    <input
                      aria-label="필드 ID"
                      value={f.id}
                      onChange={(e) => update({ id: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      aria-label="표시 이름"
                      value={f.label}
                      onChange={(e) => update({ label: e.target.value })}
                    />
                  </td>
                  <td>
                    <select
                      aria-label="유형"
                      value={f.type}
                      onChange={(e) => update({ type: e.target.value })}
                    >
                      {options.map((k) => (
                        <option key={k} value={k}>
                          {k === 'metric' ? '지표' : k}
                        </option>
                      ))}
                    </select>
                  </td>
                  {f.type === 'metric' ? (
                    <>
                      <td>
                        <select
                          aria-label="집계"
                          value={agg || ''}
                          onChange={(e) =>
                            update({
                              expression: e.target.value
                                ? e.target.value + '(`' + f.id + '`)'
                                : '',
                            })
                          }
                        >
                          <option value="">직접 입력</option>
                          {['SUM', 'AVG', 'MIN', 'MAX', 'COUNT'].map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          aria-label="계산식"
                          placeholder="COUNT(*)"
                          value={f.expression || ''}
                          onChange={(e) => update({ expression: e.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          aria-label="표시 형식"
                          value={f.format || ''}
                          onChange={(e) => update({ format: e.target.value })}
                        >
                          {['', 'number', 'compact_ko', 'percent', 'currency_krw', 'date'].map(
                            (k) => (
                              <option key={k} value={k}>
                                {k || '기본'}
                              </option>
                            ),
                          )}
                        </select>
                      </td>
                    </>
                  ) : (
                    <td colSpan={3} />
                  )}
                  <td>
                    <button
                      aria-label={f.id + ' 삭제'}
                      onClick={() => set(fields.filter((_, j) => j !== i))}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <button onClick={() => set([...fields, { id: '', label: '', type: 'string' }])}>
        ＋ 차원
      </button>
      <button onClick={() => set([...fields, { id: '', label: '', type: 'metric' }])}>
        ＋ 계산 지표
      </button>
    </>
  )
}

export default function DatasetEditor({
  owner,
  entry,
  suggested,
  token,
  revision,
  references,
  busy,
  wait,
  markChanged,
}: Props) {
  const [base, load] = useState<Source>()
  const [original, remember] = useState('')
  const [sql, write] = useState(template)
  const [id, identify] = useState(entry?.id || suggested)
  const [name, rename] = useState(entry?.name || '')
  const [dateField, choose] = useState('day')
  const [fields, set] = useState<FieldRow[]>([
    { id: 'day', label: '기준일', type: 'date' },
    { id: 'amount', label: '금액', type: 'metric', expression: 'SUM(`amount`)' },
  ])
  const [params, bind] = useState<string[][]>([])
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
  const [start, from] = useState(today),
    [end, to] = useState(today)
  const [preview, show] = useState<Preview>()
  const [error, fail] = useState('')
  const [tab, view] = useState('필드')
  const headers = {
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
    'Content-Type': 'application/json',
    ...(owner ? { 'X-Flooks-Owner': encodeURIComponent(owner) } : {}),
  }
  useEffect(() => {
    if (!entry) return
    const ctl = new AbortController()
    fetch('/api/v1/datasets/' + entry.id + '?view=edit', { headers, signal: ctl.signal })
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok) throw Error(data.error)
        if (r.headers.get('ETag') !== '"' + revision + '"')
          throw Error('Configuration changed. Reload the page.')
        const d: Source = data.dataset
        load(d)
        remember(data.sqlText)
        write(data.sqlText)
        choose(d.dateField)
        set(fromSource(d))
        bind(Object.entries(d.parameters || {}).map(([k, v]) => [k, String(v)]))
      })
      .catch((e) => {
        if (!ctl.signal.aborted) fail(e.message)
      })
    return () => ctl.abort()
  }, [entry, token, revision])
  async function run(mode: 'save' | 'dry' | 'execute') {
    fail('')
    wait(true)
    try {
      const saving = mode === 'save'
      const data = {
        ...base,
        id,
        name,
        dateField,
        ...serialize(saving ? fields : [], params),
        sqlText: sql === original && entry ? undefined : sql,
      }
      if (
        saving &&
        (!name.trim() ||
          !data.dimensions[dateField] ||
          data.dimensions[dateField].type !== 'date')
      )
        throw Error('Name and date dimension required.')
      const body = saving
        ? {
            revision,
            operations: [
              { action: entry ? 'replace' : 'create', resource: 'dataset', id, data },
            ],
          }
        : {
            sqlText: sql,
            parameters: data.parameters,
            dateRange: { start, end },
            execute: mode === 'execute',
          }
      const r = await fetch('/api/v1/' + (saving ? 'batch' : 'dataset-preview'), {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      })
      const value = await r.json()
      if (!r.ok) throw Error(value.error)
      if (saving) location.replace('?home=dataset')
      else {
        show(value)
        view(value.rows ? '결과' : '스키마')
      }
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  if (entry && !base) return <p role="alert">{error || 'SQL을 불러오는 중…'}</p>
  return (
    <fieldset disabled={busy}>
      <div className="dsLine">
        <label>
          이름
          <input value={name} onChange={(e) => rename(e.target.value)} />
        </label>
        <label>
          ID
          <input disabled={!!entry} value={id} onChange={(e) => identify(e.target.value)} />
        </label>
        <label>
          기준 날짜
          <select value={dateField} onChange={(e) => choose(e.target.value)}>
            <option value="">선택</option>
            {fields
              .filter((f) => f.type === 'date')
              .map((f, i) => (
                <option key={i} value={f.id}>
                  {f.id}
                </option>
              ))}
          </select>
        </label>
        <button className="primary" onClick={() => run('save')}>
          저장
        </button>
      </div>
      <div className="dsGrid" onChange={() => show(undefined)}>
        <Sql text={sql} set={write} />
        <div className="bindings">
          <div className="sizes">
            <label>
              @start_date
              <input type="date" value={start} onChange={(e) => from(e.target.value)} />
            </label>
            <label>
              @end_date
              <input type="date" value={end} onChange={(e) => to(e.target.value)} />
            </label>
          </div>
          {params.map((pair, i) => (
            <div key={i} className="dsLine">
              {pair.map((v, j) => (
                <input
                  key={j}
                  aria-label={j ? '정수 값' : '파라미터 이름'}
                  placeholder={j ? '정수' : '이름 (@ 제외)'}
                  value={v}
                  onChange={(e) =>
                    bind(
                      params.map((p, n) =>
                        n === i ? p.map((x, m) => (m === j ? e.target.value : x)) : p,
                      ),
                    )
                  }
                />
              ))}
              <button
                onClick={() => {
                  markChanged()
                  bind(params.filter((_, j) => i !== j))
                  show(undefined)
                }}
              >
                ×
              </button>
            </div>
          ))}
          <button
            onClick={() => {
              markChanged()
              bind([...params, ['', '0']])
              show(undefined)
            }}
          >
            ＋ 정수 파라미터
          </button>
          <p>날짜는 미리보기에만 사용합니다. 정수 값은 저장 후 차트 조회에도 적용됩니다.</p>
        </div>
      </div>
      <div className="dsLine">
        <button onClick={() => run('dry')}>SQL 검사</button>
        <button onClick={() => run('execute')}>결과 미리보기</button>
        <small>
          {busy
            ? '처리 중…'
            : preview
              ? '예상 처리량 ' + preview.bytes.toLocaleString() + ' B'
              : '검사는 무료 · 실행은 최대 50행, 과금 상한 1 GiB'}
        </small>
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="dsTabs">
        {['필드', '스키마', '결과', '참조'].map((k) => (
          <button key={k} aria-pressed={tab === k} onClick={() => view(k)}>
            {k} {k === '필드' ? fields.length : k === '참조' ? references.length : ''}
          </button>
        ))}
      </div>
      <div>
        {tab === '필드' ? (
          <Fields
            fields={fields}
            set={(next) => {
              markChanged()
              set(next)
            }}
          />
        ) : tab === '참조' ? (
          references.length ? (
            references.map((r) => (
              <p key={r.key}>
                <a href={link(r.kind, r.id)} target="_blank" rel="noreferrer">
                  {r.kind} · {r.name} ↗
                </a>
              </p>
            ))
          ) : (
            '참조 없음'
          )
        ) : !preview ? (
          'SQL 검사를 먼저 실행하세요.'
        ) : tab === '스키마' ? (
          <>
            <button
              onClick={() => {
                markChanged()
                set(importFields(fields, preview.schema))
                view('필드')
              }}
            >
              ＋ 새 단일 필드를 차원으로 추가
            </button>
            <div className="dsScroll">
              <table>
                <tbody>
                  {preview.schema.map((c) => (
                    <tr key={c.name}>
                      <td>{c.name}</td>
                      <td>
                        {c.type}
                        {c.repeated ? '[]' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : !preview.rows ? (
          '결과 미리보기를 실행하세요.'
        ) : !preview.rows.length ? (
          '데이터 없음'
        ) : (
          <div className="dsScroll">
            <table>
              <thead>
                <tr>
                  {preview.schema.map((c) => (
                    <th key={c.name}>{c.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row, i) => (
                  <tr key={i}>
                    {preview.schema.map((c) => (
                      <td key={c.name}>
                        {typeof row[c.name] === 'object'
                          ? JSON.stringify(row[c.name])
                          : String(row[c.name])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </fieldset>
  )
}
