import { useEffect, useState } from 'react'
import Modal from '../components/Modal'
import { labels, type Entry } from './library'
import './history.css'

type Version = {
  id: string
  at: string
  actor: string
  restoredFrom?: string
  before: unknown
  after: unknown
  blocked?: string
}
type History = { versions: Version[]; current: unknown; revision: string; affected: string[] }

function display(value: unknown) {
  if (value === undefined) return '미설정'
  if (typeof value === 'string' && value) return value
  return JSON.stringify(value)
}

function differences(
  a: unknown,
  b: unknown,
  path = '',
): { path: string; from: string; to: string }[] {
  if (a === b) return []
  if (
    a &&
    b &&
    typeof a === 'object' &&
    typeof b === 'object' &&
    Array.isArray(a) === Array.isArray(b)
  ) {
    const left = a as Record<string, unknown>,
      right = b as Record<string, unknown>
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap((key) =>
      differences(
        left[key],
        right[key],
        Array.isArray(a) ? path + '[' + key + ']' : [path, key].filter(Boolean).join('.'),
      ),
    )
  }
  return [{ path: path || '전체 설정', from: display(a), to: display(b) }]
}

export default function VersionHistory({
  previewOnly,
  entry,
  token,
  entries,
  close,
}: {
  previewOnly?: boolean
  entry: Pick<Entry, 'id' | 'kind' | 'name'>
  token: string
  entries: Entry[]
  close: () => void
}) {
  const [history, setHistory] = useState<History>()
  const [index, select] = useState(0)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [preview, review] = useState(false)
  const version = history?.versions[index]
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const res = await fetch('/api/v1/' + entry.kind + 's/' + entry.id + '?view=history', {
        headers: token ? { Authorization: 'Bearer ' + token } : {},
        signal: controller.signal,
      })
      const data = await res.json()
      if (!res.ok) throw Error(data.error)
      setHistory(data)
    }
    load().catch((e) => {
      if (!controller.signal.aborted)
        fail(previewOnly ? '이력을 불러올 수 없습니다.' : e.message)
    })
    return () => controller.abort()
  }, [entry.kind, entry.id, token])

  async function restore() {
    if (previewOnly || !history || !version || busy) return
    wait(true)
    fail('')
    try {
      const res = await fetch('/api/v1/batch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({
          revision: history.revision,
          operations: [
            {
              action: 'restore',
              resource: entry.kind,
              id: entry.id,
              data: { version: version.id },
            },
          ],
        }),
      })
      if (res.status === 409)
        throw Error('다른 변경이 저장되었습니다. 이력을 다시 열어 최신 내용을 확인하세요.')
      if (!res.ok) throw Error((await res.json()).error)
      location.reload()
    } catch (e) {
      fail((e as Error).message)
      wait(false)
    }
  }
  const rows = version
    ? preview
      ? differences(history?.current, version.before)
      : differences(version.before, version.after)
    : []
  return (
    <Modal
      className="manage versions"
      aria-label="변경 이력"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="shelfHead">
        <h2>변경 이력</h2>
        <button disabled={busy} onClick={close} aria-label="이력 닫기">
          ✕
        </button>
      </div>
      <strong>
        {labels[entry.kind]} · {entry.name}
      </strong>
      {!history && !error && <p>이력을 가져오는 중…</p>}
      {history && !version && (
        <p>기록된 변경이 없습니다. 다음 저장부터 이곳에서 이전 설정을 확인할 수 있습니다.</p>
      )}
      {version && history && (
        <>
          <nav aria-label="저장 기록">
            {history.versions.map((v, i) => (
              <button
                key={v.id}
                disabled={busy}
                aria-pressed={index === i}
                onClick={() => {
                  select(i)
                  review(false)
                  fail('')
                }}
              >
                <b>
                  {v.restoredFrom ? '복원' : v.before ? '수정' : '생성'} · {v.actor}
                </b>
                <time dateTime={v.at}>{new Date(v.at).toLocaleString('ko-KR')}</time>
              </button>
            ))}
          </nav>
          {!previewOnly && history.affected.length > 0 && (
            <p>
              영향받는 항목 ·{' '}
              {history.affected
                .map((key) => {
                  const item = entries.find((e) => e.key === key)
                  return item ? labels[item.kind] + ' ' + item.name : key
                })
                .join(', ')}
            </p>
          )}
          <div className="diff" key={version.id + preview}>
            <div>
              <b>{preview ? '현재 설정' : '변경 전'}</b>
              <b>{preview ? '복원 후' : '변경 후'}</b>
            </div>
            {rows.map((r, i) => (
              <div key={i}>
                <code>{r.path}</code>
                <span>{r.from}</span>
                <span>{r.to}</span>
              </div>
            ))}
            {!rows.length && <p>표시할 차이가 없습니다.</p>}
          </div>
          <p>
            {(previewOnly && version.blocked
              ? '현재 복원할 수 없는 버전입니다.'
              : version.blocked) ||
              (preview
                ? previewOnly
                  ? '초안을 보호하기 위해 복원은 홈의 변경 이력에서 실행하세요.'
                  : '선택한 항목만 새 버전으로 저장합니다. 권한과 소유자는 유지됩니다.'
                : '이 변경 직전의 설정으로 복원할 수 있습니다.')}
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {version && !version.blocked && (
        <div className="versionActions">
          {preview && (
            <button
              disabled={busy}
              onClick={() => {
                review(false)
                fail('')
              }}
            >
              변경 내역으로
            </button>
          )}
          {!(previewOnly && preview) && (
            <button
              disabled={busy}
              className="primary"
              onClick={() => (preview ? restore() : review(true))}
            >
              {busy ? '저장 중…' : preview ? '새 버전으로 복원' : '복원 미리보기'}
            </button>
          )}
        </div>
      )}
    </Modal>
  )
}
