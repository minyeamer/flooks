import { useRef, useState } from 'react'
import { noteKeys, metricNotes } from './datasetModel'
import type { Entry } from './library'
import { connect, groups, notesPatch, readModels, type Model, type Catalog } from './catalog'
import './catalog.css'

type Props = {
  entry: Entry
  editable: boolean
  revision: string
  token: string
  markChanged: () => void
  busy: boolean
  wait: (v: boolean) => void
}
export default function DatasetDocs({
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
  const fields = groups.flatMap((kind) =>
    Object.entries(doc[kind] ?? {}).map(([id, f]) => ({ kind, id, f })),
  )
  const visible = fields.filter(
    ({ id, f, kind }) =>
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
                {model && (
                  <button onClick={() => update(connect(doc, model))}>설명 갱신</button>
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
            {editing && model && (
              <small>
                모델 칼럼 {model.columns.size}개 · 연결된 필드{' '}
                {fields.filter(({ f }) => f.dbtColumn).length}개
              </small>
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
                            })
                          }
                        >
                          <option value="">연결 안 함</option>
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
                {f.dbtColumn && <small>dbt · {f.dbtColumn}</small>}
                {f.dbtDescription && <p>{f.dbtDescription}</p>}
              </div>
            </div>
          )
        })}
      </div>
    </fieldset>
  )
}
