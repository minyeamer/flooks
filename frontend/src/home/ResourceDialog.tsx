import VersionHistory from './VersionHistory'
import DatasetDocs from './DatasetDocs'
import Modal from '../components/Modal'
import { OwnerSelect } from '../Access'
import DatasetEditor from './DatasetEditor'
import { useRef, useState, type FormEvent } from 'react'
import { newChart } from '../editor/Properties'
import { fresh } from '../editor/model'
import {
  blank,
  imported,
  labels,
  types,
  link,
  readList,
  storeList,
  type Board,
  type Entry,
  type Kind,
  type Library,
} from './library'

const verbs = {
  detail: '관리',
  create: '만들기',
  copy: '복제',
  edit: '설정',
  delete: '삭제',
  import: '가져오기',
  unlock: '편집 권한 확인',
}
export type Action = keyof typeof verbs
type Props = {
  kind: Kind
  entry?: Entry
  action: Action
  lib: Library
  token: string
  authorize: (secret: string) => Promise<void>
  close: () => void
}

function download(entry: Entry) {
  const json = JSON.stringify(entry.data, null, 2)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  a.download = entry.id + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export default function ResourceDialog({
  kind,
  entry,
  action,
  lib,
  token,
  authorize,
  close,
}: Props) {
  const [history, showHistory] = useState(false)
  const [mode, change] = useState(action)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [dataset, choose] = useState(Object.keys(lib.datasets)[0] || '')
  const [type, setType] = useState('scorecard')
  const [json, write] = useState('')
  const board = kind === 'dashboard' ? (entry?.data as Board) : undefined
  const [owner, setOwner] = useState('')
  const level = entry && lib.access ? lib.access[entry.key]?.level || 0 : 4
  const locked = kind === 'dataset' && !lib.admin
  const creating = mode === 'create' || mode === 'copy'
  const documenting = kind === 'dataset' && mode === 'detail'
  const title = documenting ? '데이터셋 문서' : labels[kind] + ' ' + verbs[mode]
  const used = Object.fromEntries(
    lib.entries.filter((v) => v.kind === kind).map((v) => [v.id, true]),
  )
  const lastBoard = kind === 'dashboard' && Object.keys(used).length === 1
  const suggested = fresh(entry?.id || kind, used)
  const references = entry
    ? lib.entries.filter((r) => {
        const v = r.data
        if ('panels' in v)
          return kind === 'chart'
            ? v.panels.some((p) => p.chart === entry.id)
            : kind === 'dataset' &&
                (v.filters?.some((f) => f.dataset === entry.id) ||
                  v.panels.some((p) =>
                    lib.entries.some(
                      (c) =>
                        c.kind === 'chart' &&
                        c.id === p.chart &&
                        'dataset' in c.data &&
                        c.data.dataset === entry.id,
                    ),
                  ))
        return kind === 'dataset' && 'dataset' in v && v.dataset === entry.id
      })
    : []
  const changed = useRef(false)
  function markChanged() {
    changed.current = true
  }
  function dismiss() {
    if (busy) return
    if (changed.current && !confirm('저장하지 않은 변경을 버릴까요?')) return
    close()
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || mode === 'detail') return
    const form = new FormData(e.currentTarget)
    const get = (k: string) => String(form.get(k) || '').trim()
    wait(true)
    fail('')
    try {
      if (mode === 'unlock') {
        await authorize(get('token'))
        return
      }
      const id = creating ? get('id') : entry?.id
      const name = get('name')
      const width = Number(get('width')),
        height = Number(get('height'))
      let operations: unknown[]
      if (mode === 'import') operations = imported(kind, JSON.parse(json))
      else if (mode === 'delete') operations = [{ action: 'delete', resource: kind, id }]
      else {
        if (!name) throw Error('이름을 입력하세요.')
        let data: object
        if (mode === 'edit')
          data =
            kind === 'dashboard'
              ? { title: name, canvas: { width, height } }
              : kind === 'chart'
                ? { title: name }
                : { name }
        else if (mode === 'copy')
          data = { ...entry!.data, id, ...(kind === 'dataset' ? { name } : { title: name }) }
        else if (kind === 'dashboard') data = blank(id!, name, width, height)
        else if (kind === 'chart') {
          const chart = newChart(type, lib.datasets[dataset], dataset, id!)
          data = {
            ...chart,
            title: name,
            ...(type === 'scorecard' ? { metric: get('metric') } : {}),
          }
        } else data = { ...JSON.parse(json), id, name }
        operations = [{ resource: kind, action: creating ? 'create' : 'patch', id, data }]
      }
      const response = await fetch('/api/v1/batch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(owner ? { 'X-Flooks-Owner': encodeURIComponent(owner) } : {}),
          ...(kind === 'dataset' && token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({ revision: lib.revision, operations }),
      })
      const result = await response.json()
      if (!response.ok) throw Error(result.error)
      if (mode === 'delete')
        for (const k of ['favorites', 'recent'])
          storeList(
            k,
            readList(k).filter((key) => key !== entry!.key),
          )
      if (creating && kind === 'dashboard') location.assign(link(kind, id!))
      else location.replace('?home=' + kind)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const ds = lib.datasets[dataset]
  const editingDataset = !locked && kind === 'dataset' && (mode === 'create' || mode === 'edit')
  return (
    <Modal
      className={
        documenting ? 'manage catalogDialog' : editingDataset ? 'manage studio' : 'manage'
      }
      aria-label={title}
      onChangeCapture={(e) => {
        if (
          !documenting &&
          mode !== 'unlock' &&
          !(e.target instanceof HTMLInputElement && e.target.type === 'date')
        )
          markChanged()
      }}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
    >
      <div className="shelfHead">
        <h2>{title}</h2>
        <button type="button" disabled={busy} aria-label="닫기" onClick={dismiss}>
          ✕
        </button>
      </div>
      {(creating || mode === 'import') && (
        <OwnerSelect list={lib.access} value={owner} set={setOwner} />
      )}
      {editingDataset ? (
        <DatasetEditor
          owner={owner}
          entry={entry}
          suggested={suggested}
          token={token}
          revision={lib.revision}
          references={references}
          busy={busy}
          wait={wait}
          markChanged={markChanged}
        />
      ) : mode === 'detail' && entry ? (
        <>
          <h3>{entry.name}</h3>
          <code>{entry.id}</code>
          <p>{entry.info}</p>
          {kind === 'chart' && 'dataset' in entry.data && (
            <p>
              <a href={link('dataset', entry.data.dataset)}>
                데이터셋 문서 · {lib.datasets[entry.data.dataset]?.name || entry.data.dataset} ↗
              </a>
            </p>
          )}
          {lib.editor && level >= 2 && (
            <button
              disabled={busy}
              onClick={() => {
                if (changed.current) {
                  fail('편집 중인 내용을 먼저 저장하거나 취소하세요.')
                  return
                }
                showHistory(true)
              }}
            >
              변경 이력
            </button>
          )}
          {error && <p role="alert">{error}</p>}
          {history && (
            <VersionHistory
              entry={entry}
              entries={lib.entries}
              token={token}
              close={() => showHistory(false)}
            />
          )}
          {documenting && (
            <DatasetDocs
              entries={lib.entries}
              entry={entry}
              editable={lib.editor && level >= 2 && (!locked || !!lib.access)}
              revision={lib.revision}
              token={token}
              markChanged={markChanged}
              busy={busy}
              wait={wait}
            />
          )}
          {references.length > 0 && (
            <p>
              사용 중 ·{' '}
              {references.map((r) => (
                <a key={r.key} href={link(r.kind, r.id)}>
                  {r.name}{' '}
                </a>
              ))}
            </p>
          )}
          <div className="commands">
            {kind === 'dashboard' && (
              <a className="primary" href={link(kind, entry.id)}>
                열기
              </a>
            )}
            {lib.editor && locked && lib.access && level >= 2 && (
              <>
                <button onClick={() => change('edit')}>이름 변경</button>
                {level >= 3 && (
                  <button disabled={!!references.length} onClick={() => change('delete')}>
                    삭제
                  </button>
                )}
              </>
            )}
            {lib.editor && !locked && level >= 2 && (
              <>
                <button onClick={() => change('edit')}>
                  {kind === 'dashboard'
                    ? '이름 및 캔버스'
                    : kind === 'dataset'
                      ? 'SQL 및 필드 편집'
                      : '이름 변경'}
                </button>
                <button onClick={() => change('copy')}>복제</button>
                <button
                  className="danger"
                  disabled={level < 3 || !!references.length || lastBoard}
                  title={lastBoard ? '마지막 대시보드는 삭제할 수 없습니다.' : undefined}
                  onClick={() => change('delete')}
                >
                  삭제
                </button>
              </>
            )}
            {!locked && <button onClick={() => download(entry)}>JSON 내보내기</button>}
            {lib.editor && !lib.access && locked && (
              <button onClick={() => change('unlock')}>편집 권한 확인</button>
            )}
          </div>
          {locked && <p>데이터셋 원본을 내보내려면 편집 권한이 필요합니다.</p>}
          {documenting ? (
            <details>
              <summary>JSON 보기</summary>
              <pre>{JSON.stringify(entry.data, null, 2)}</pre>
            </details>
          ) : (
            <pre>{JSON.stringify(entry.data, null, 2)}</pre>
          )}
        </>
      ) : (
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            {mode === 'unlock' ? (
              <>
                <p>
                  서버의 FLOOKS_DATASET_WRITE=1 설정과 API 토큰이 필요합니다. 토큰은 이 화면을
                  벗어나면 유지되지 않습니다.
                </p>
                <label>
                  API 토큰
                  <input required type="password" autoComplete="off" name="token" />
                </label>
              </>
            ) : mode === 'delete' ? (
              <p>‘{entry?.name}’ 설정을 삭제할까요? 이 작업은 되돌릴 수 없습니다.</p>
            ) : mode === 'import' ? (
              <>
                <p>기존 ID는 덮어쓰지 않습니다. 참조하는 리소스를 먼저 등록하세요.</p>
                <input
                  aria-label="JSON 파일"
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    try {
                      if (f.size > 4194304) throw Error('4 MiB 이하의 파일을 선택하세요.')
                      write(await f.text())
                      fail('')
                    } catch (e) {
                      write('')
                      fail(String(e))
                    }
                  }}
                />
                <label>
                  JSON
                  <textarea
                    required
                    rows={10}
                    value={json}
                    onChange={(e) => write(e.target.value)}
                  />
                </label>
              </>
            ) : (
              <>
                <label>
                  이름
                  <input
                    name="name"
                    autoFocus
                    required
                    defaultValue={(entry?.name || '') + (mode === 'copy' ? ' 사본' : '')}
                  />
                </label>
                {creating && (
                  <label>
                    ID
                    <input
                      name="id"
                      required
                      pattern="[a-zA-Z_][a-zA-Z_0-9]*"
                      title="영문 또는 밑줄로 시작하는 영문, 숫자, 밑줄"
                      defaultValue={suggested}
                    />
                  </label>
                )}
                {kind === 'dashboard' && mode !== 'copy' && (
                  <div className="sizes">
                    <label>
                      너비 (px)
                      <input
                        type="number"
                        required
                        name="width"
                        defaultValue={board?.canvas.width || 1500}
                        min={board?.datePicker ? 1 : 365}
                      />
                    </label>
                    <label>
                      높이 (px)
                      <input
                        type="number"
                        required
                        name="height"
                        defaultValue={board?.canvas.height || 900}
                        min={board?.datePicker ? 1 : 54}
                      />
                    </label>
                  </div>
                )}
                {mode === 'copy' && kind !== 'chart' && (
                  <p>
                    {kind === 'dashboard'
                      ? '원본과 차트를 공유합니다. 독립적으로 편집하려면 차트도 복제하세요.'
                      : '원본과 SQL 파일을 공유합니다.'}
                  </p>
                )}
                {mode === 'create' && kind === 'chart' && (
                  <>
                    <label>
                      데이터셋
                      <select required value={dataset} onChange={(e) => choose(e.target.value)}>
                        {Object.entries(lib.datasets).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.name || k}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      차트 유형
                      <select value={type} onChange={(e) => setType(e.target.value)}>
                        {Object.entries(types).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    {type === 'scorecard' && (
                      <label>
                        지표
                        <select name="metric" required>
                          {Object.entries(ds?.metrics || {}).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <p>차트를 배치한 뒤 편집기에서 세부 속성을 변경할 수 있습니다.</p>
                  </>
                )}
              </>
            )}
            {error && (
              <div className="notice" role="alert">
                {error}
              </div>
            )}
            <div className="commands">
              <button type="button" onClick={dismiss}>
                취소
              </button>
              <button className={mode === 'delete' ? 'danger' : 'primary'}>
                {busy ? '처리 중…' : mode === 'edit' ? '저장' : verbs[mode]}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </Modal>
  )
}
