import { useMemo, useRef, useState } from 'react'
import { noteKeys, metricNotes } from './datasetModel'
import { link, type Entry } from './library'
import FreshnessSettings from './FreshnessSettings'
import { fieldUsage, planSync } from './dbt'
import { connect, groups, notesPatch, readModels, type Model, type Catalog } from './catalog'
import './catalog.css'

const properties: Record<string, string> = {
  dbtType: '자료형',
  dbtDescription: '설명',
  dbtParents: '직접 참조',
  dbtColumn: '칼럼',
}

type Props = {
  entries: Entry[]
  entry: Entry
  editable: boolean
  revision: string
  token: string
  markChanged: () => void
  busy: boolean
  wait: (v: boolean) => void
}
export default function DatasetDocs({
  entries,
  entry,
  editable,
  revision,
  token,
  markChanged,
  busy,
  wait,
}: Props) {
  const [editing, edit] = useState(false)
  const [doc, set] = useState<Catalog>(entry.data as Catalog)
  const fileInput = useRef<HTMLInputElement>(null)
  const [models, load] = useState<Model[]>([])
  const [error, fail] = useState('')
  const params = new URLSearchParams(location.search)
  const target =
    params.get('id') === entry.id && params.get('home') === 'dataset'
      ? params.get('metric')
      : null
  const [focused, focus] = useState(
    target && Object.hasOwn(doc.metrics ?? {}, target) ? target : '',
  )
  const [query, search] = useState('')
  const [filter, show] = useState('all')
  const model = models.find((m) => m.id === doc.dbtModel)
  const names = useMemo(() => new Map(entries.map((e) => [e.key, e.name])), [entries])
  const usage = useMemo(
    () =>
      fieldUsage(
        entry.id,
        entries.flatMap(({ data }) => ('dataset' in data ? [data] : [])),
        entries.flatMap(({ data }) => ('panels' in data ? [data] : [])),
      ),
    [entry.id, entries],
  )
  const report = useMemo(
    () => (models.length && doc.dbtModel ? planSync(doc, model) : null),
    [models, model, doc],
  )
  const missing = report?.fields.filter((f) => f.status === 'missing') ?? []
  const [onlyMissing, limit] = useState(false)
  const fields = groups.flatMap((kind) =>
    Object.entries(doc[kind] ?? {}).map(([id, f]) => ({ kind, id, f })),
  )
  const visible = fields.filter(
    ({ id, f, kind }) =>
      (!onlyMissing || !missing.length || missing.some((f) => f.id === id)) &&
      (!focused || (kind === 'metrics' && id === focused)) &&
      (filter === 'all' || filter === kind) &&
      [id, f.label, f.description, f.origin, f.dbtDescription, f.dbtColumn].some((v) =>
        v?.toLowerCase().includes(query.toLowerCase().trim()),
      ),
  )
  function update(next: Partial<Catalog>) {
    markChanged()
    set({ ...doc, ...next })
  }
  async function save() {
    wait(true)
    fail('')
    try {
      const r = await fetch('/api/v1/batch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({
          revision,
          operations: [
            { resource: 'dataset', action: 'patch', id: entry.id, data: notesPatch(doc) },
          ],
        }),
      })
      if (!r.ok) throw Error((await r.json()).error)
      location.replace('?home=dataset&id=' + encodeURIComponent(entry.id))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <fieldset className="datasetDocs" disabled={busy}>
      <div className="docActions docToolbar">
        <b>데이터 출처</b>
        {editable &&
          (editing ? (
            <button className="primary" onClick={save}>
              문서 저장
            </button>
          ) : (
            <button onClick={() => edit(true)}>문서 편집</button>
          ))}
      </div>
      <div className="docIntro">
        {editing ? (
          <>
            <label>
              출처
              <input
                value={doc.origin ?? ''}
                placeholder="원본 시스템 또는 테이블"
                onChange={(e) => update({ origin: e.target.value })}
              />
            </label>
            <label>
              데이터셋 설명
              <textarea
                rows={3}
                value={doc.description ?? ''}
                onChange={(e) => update({ description: e.target.value })}
              />
            </label>
            <button onClick={() => fileInput.current?.click()}>dbt 문서 가져오기</button>
            <input
              ref={fileInput}
              hidden
              aria-label="dbt 문서 가져오기"
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                e.target.value = ''
                fail('')
                wait(true)
                try {
                  limit(false)
                  load(readModels(await file.text()))
                } catch (e) {
                  load([])
                  fail((e as Error).message)
                } finally {
                  wait(false)
                }
              }}
            />
            <small>
              manifest.json에서 모델을 선택하세요. 동일한 필드 ID의 설명을 연결하고 직접 작성한
              설명은 유지합니다. 저장한 내용은 데이터셋 조회자에게 표시됩니다.
            </small>
            {!!models.length && (
              <div className="docActions">
                <select
                  aria-label="dbt 모델"
                  value={model?.id ?? ''}
                  onChange={(e) =>
                    update(
                      connect(
                        doc,
                        models.find((m) => m.id === e.target.value),
                      ),
                    )
                  }
                >
                  <option disabled value="">
                    모델 선택
                  </option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.alias ? m.alias + ' · ' : ''}
                      {m.id}
                    </option>
                  ))}
                </select>
                {model && report && (
                  <button
                    disabled={!!report.blocked.length || !report.changes.length}
                    onClick={() => update(connect(doc, model))}
                  >
                    설명 갱신
                  </button>
                )}
              </div>
            )}
            {doc.dbtModel && (
              <button onClick={() => update(connect(doc))}>dbt 연결 해제</button>
            )}
          </>
        ) : (
          <>
            {doc.origin && <code>{doc.origin}</code>}
            {doc.description && <p>{doc.description}</p>}
            {!doc.origin && !doc.description && !doc.dbtModel && (
              <small>등록된 출처와 설명이 없습니다.</small>
            )}
          </>
        )}
        <FreshnessSettings
          doc={doc}
          editing={editing}
          change={(freshness) => update({ freshness })}
        />
        {doc.dbtModel && (
          <div className="dbtSummary">
            <b>dbt</b> <code>{doc.dbtModel}</code>
            {doc.dbtDescription && <p>{doc.dbtDescription}</p>}
            {!!doc.dbtParents?.length && (
              <details>
                <summary>직접 참조한 모델과 원본 · {doc.dbtParents.length}개</summary>
                {doc.dbtParents.map((k) => (
                  <code key={k}>{k}</code>
                ))}
              </details>
            )}
            {doc.dbtGeneratedAt && (
              <small>
                연결한 manifest · {new Date(doc.dbtGeneratedAt).toLocaleString('ko-KR')}
              </small>
            )}
            {editing && report && (
              <div className="dbtReport">
                <b>동기화 미리보기</b>
                {report.blocked.map((reason) => (
                  <small key={reason}>자동 갱신 중단 · {reason}</small>
                ))}
                <small>
                  칼럼 일치 {report.fields.filter((f) => f.status === 'matched').length}개 ·
                  누락 {missing.length}개 · 미확인{' '}
                  {report.fields.filter((f) => f.status === 'unverified').length}개
                </small>
                {report.changes.length > 0 && (
                  <details>
                    <summary>문서 변경 {report.changes.length}건</summary>
                    {report.changes.map((c) => (
                      <small key={c.field + '/' + c.property}>
                        {c.field || '모델'} · {properties[c.property]} ·{' '}
                        {String(c.before ?? '미등록')} → {String(c.after)}
                      </small>
                    ))}
                  </details>
                )}
                {missing.length > 0 && (
                  <button
                    aria-pressed={onlyMissing}
                    onClick={() => {
                      limit(!onlyMissing)
                      focus('')
                      search('')
                      show('all')
                    }}
                  >
                    {onlyMissing ? '전체 필드 보기' : '누락 필드 사용처 보기'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {error && <div role="alert">{error}</div>}
      </div>
      {focused && <button onClick={() => focus('')}>모든 필드 보기</button>}
      <div className="docActions docSearch">
        <input
          type="search"
          aria-label="필드 검색"
          placeholder="필드 이름, ID, 설명, 출처 검색"
          value={query}
          onChange={(e) => {
            focus('')
            search(e.target.value)
          }}
        />
        <select
          aria-label="필드 분류"
          value={filter}
          onChange={(e) => {
            focus('')
            show(e.target.value)
          }}
        >
          <option value="all">전체 {fields.length}</option>
          <option value="dimensions">차원</option>
          <option value="metrics">지표</option>
        </select>
      </div>
      <div className="docFields">
        {!visible.length && <p>일치하는 필드가 없습니다.</p>}
        {visible.map(({ kind, id, f }) => {
          const refs = usage(id)
          const check = report?.fields.find((v) => v.id === id)
          function change(values: Partial<typeof f>) {
            update({ [kind]: { ...doc[kind], [id]: { ...f, ...values } } })
          }
          return (
            <div key={kind + id} className="docField">
              <div>
                <strong>{f.label}</strong>
                <code>{id}</code>
                <small>
                  {kind === 'dimensions' ? '차원' : '지표'}
                  {(f.type || f.format) && ' · ' + (f.type || f.format)}
                  {id === doc.dateField && ' · 기준 날짜'}
                </small>
              </div>
              <div>
                {editing ? (
                  <>
                    <label>
                      설명
                      <textarea
                        rows={2}
                        aria-label={id + ' 설명'}
                        value={f.description ?? ''}
                        onChange={(e) => change({ description: e.target.value })}
                      />
                    </label>
                    <label>
                      출처
                      <input
                        aria-label={id + ' 출처'}
                        value={f.origin ?? ''}
                        onChange={(e) => change({ origin: e.target.value })}
                      />
                    </label>
                    {kind === 'metrics' &&
                      noteKeys.map((k) => (
                        <label key={k}>
                          {metricNotes[k]}
                          <input
                            aria-label={id + ' ' + metricNotes[k]}
                            value={f[k] ?? ''}
                            onChange={(e) => change({ [k]: e.target.value })}
                          />
                        </label>
                      ))}
                    {model && model.columns.size > 0 && (
                      <label>
                        dbt 칼럼
                        <select
                          aria-label={id + ' dbt 칼럼'}
                          value={f.dbtColumn ?? ''}
                          onChange={(e) =>
                            change({
                              dbtColumn: e.target.value,
                              dbtDescription: model.columns.get(e.target.value),
                              dbtType: model.types.get(e.target.value),
                            })
                          }
                        >
                          <option value="">연결 안 함</option>
                          {f.dbtColumn && !model.columns.has(f.dbtColumn) && (
                            <option value={f.dbtColumn}>{f.dbtColumn} (누락)</option>
                          )}
                          {[...model.columns.keys()].map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </>
                ) : (
                  <>
                    {f.description && <p>{f.description}</p>}
                    {f.origin && <small>출처 · {f.origin}</small>}
                    {kind === 'metrics' &&
                      noteKeys.map(
                        (k) =>
                          f[k] && (
                            <small key={k}>
                              {metricNotes[k]} · {f[k]}
                            </small>
                          ),
                      )}
                    {!noteKeys.some((k) => f[k]) &&
                      !f.description &&
                      !f.dbtDescription &&
                      !f.origin &&
                      !f.dbtColumn && <small>설명 미등록</small>}
                  </>
                )}
                {doc.dbtModel && (
                  <small>
                    {check?.status === 'matched'
                      ? '칼럼 확인'
                      : check?.status === 'missing'
                        ? '칼럼 누락'
                        : f.dbtColumn
                          ? '저장된 칼럼'
                          : '모델 참조만 있음'}
                    {((check?.column && check.status !== 'unverified') || f.dbtColumn) &&
                      ' · ' + (check?.column || f.dbtColumn)}
                    {f.dbtType && ' · ' + f.dbtType}
                  </small>
                )}
                {!!check?.candidates.length && (
                  <small>이름 변경 후보 · {check.candidates.join(', ')}</small>
                )}
                {refs.length ? (
                  <details className="dbtUsage">
                    <summary>
                      사용처 · 차트 {refs.filter((r) => r.chart).length}개 · 대시보드{' '}
                      {new Set(refs.flatMap((r) => r.dashboards)).size}개
                    </summary>
                    {refs.map(({ chart, dashboards }) => (
                      <div key={chart ?? 'filter'}>
                        {chart ? (
                          <a target="_blank" rel="noopener" href={link('chart', chart)}>
                            {names.get('chart/' + chart) || chart}
                          </a>
                        ) : (
                          '필터 원본'
                        )}
                        {dashboards.map((board, i) => (
                          <span key={board}>
                            {' '}
                            {i ? '·' : '→'}{' '}
                            <a target="_blank" rel="noopener" href={link('dashboard', board)}>
                              {names.get('dashboard/' + board) || board}
                            </a>
                          </span>
                        ))}
                      </div>
                    ))}
                  </details>
                ) : (
                  <small>조회 가능한 차트·필터에서 직접 사용하지 않음</small>
                )}
                {f.dbtDescription && <p>{f.dbtDescription}</p>}
              </div>
            </div>
          )
        })}
      </div>
    </fieldset>
  )
}
