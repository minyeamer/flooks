import { useEffect, useMemo, useState } from 'react'
import Modal from '../components/Modal'
import VersionHistory from '../home/VersionHistory'
import { operations, serialize, type Session, type Draft } from './model'
import { inspectDraft, validationTarget, type Finding } from './inspectDraft'
import './preflight.css'

export default function Preflight({
  s,
  draft,
  busy,
  close,
  save,
  jump,
}: {
  s: Session
  draft: Draft
  busy: boolean
  close: () => void
  save: () => void
  jump: (finding: Finding) => void
}) {
  const [history, view] = useState<string>()
  const [check, setCheck] = useState('')
  const [invalid, mark] = useState<Finding>()
  const [attempt, retry] = useState(0)
  const [confirmed, confirm] = useState(false)
  const { findings, ops } = useMemo(
    () => ({
      findings: inspectDraft(s, draft),
      ops: operations(s, serialize(s, draft)),
    }),
    [s, draft],
  )
  const errors = findings.filter((f) => f.severity === 'error')
  const warnings = findings.filter((f) => f.severity === 'warning')
  const board = s.document.dashboard
  useEffect(() => {
    if (errors.length || !ops.length) return
    const controller = new AbortController()
    async function validate() {
      const r = await fetch('/api/v1/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ revision: s.document.revision, operations: ops }),
      })
      const data = await r.json()
      if (controller.signal.aborted) return
      // Validation may refer to inaccessible dependencies. Never echo raw server errors.
      if (r.status === 400) mark(validationTarget(draft, data.error))
      setCheck(
        r.status === 409
          ? '외부 변경이 있습니다. 초안을 확인한 뒤 다시 열어 주세요.'
          : r.status === 403
            ? '변경 권한이 없는 항목이 있습니다.'
            : r.ok && data.valid === true
              ? 'ok'
              : '설정을 저장할 수 없습니다. 차트와 대시보드의 연결을 확인하세요.',
      )
    }
    validate().catch(() => {
      if (!controller.signal.aborted) setCheck('검사 서버에 연결할 수 없습니다.')
    })
    return () => controller.abort()
  }, [ops, attempt, errors.length, s, draft])
  const failed = check && check !== 'ok'
  const ready = check === 'ok' && (!warnings.length || confirmed) && !busy
  return (
    <>
      <Modal
        className="preflight"
        aria-label="게시 전 검사"
        onCancel={(e) => {
          e.preventDefault()
          if (!busy) close()
        }}
      >
        <div className="checkHead">
          <h2>게시 전 검사</h2>
          <button disabled={busy} onClick={close} aria-label="검사 닫기">
            ✕
          </button>
        </div>
        <div className="checkBody">
          <strong>
            오류 {errors.length + (failed ? 1 : 0)} · 경고 {warnings.length}
          </strong>
          <p role="status">
            {!ops.length && !errors.length
              ? '저장할 변경이 없습니다.'
              : errors.length
                ? '오류를 선택해 수정한 뒤 다시 검사하세요.'
                : failed
                  ? check
                  : check
                    ? '서버 검사 통과'
                    : '서버에서 변경 사항을 확인하고 있습니다…'}
          </p>
          {failed && (
            <button
              onClick={() => {
                mark(undefined)
                setCheck('')
                retry(attempt + 1)
              }}
            >
              다시 검사
            </button>
          )}
          {[
            ...errors,
            ...(invalid ? [invalid] : []),
            ...warnings,
            ...findings.filter((f) => f.severity === 'info'),
          ].map((f, i) => (
            <button
              className="finding"
              key={i}
              data-level={f.severity}
              disabled={busy}
              onClick={() => jump(f)}
            >
              <b>
                {f.severity === 'error' ? '오류' : f.severity === 'warning' ? '경고' : '변경'}
              </b>
              <span>
                <strong>{f.label}</strong>
                {f.message}
              </span>
              <small>
                {f.mobile ? '모바일 · ' : ''}
                {f.tab} ›
              </small>
            </button>
          ))}
          <h3>변경 범위와 저장 기록</h3>
          <div className="checkResource">
            <span>
              {board.title} ·{' '}
              {ops.some((o) => o.resource === 'dashboard') ? '배치 및 설정 변경' : '대시보드'}
            </span>
            <button disabled={busy} onClick={() => view('')}>
              대시보드 이력
            </button>
          </div>
          {ops
            .filter((o) => o.resource === 'chart')
            .map((o) => (
              <div className="checkResource" key={o.id}>
                <span>
                  {o.data.title || o.id} · {o.action === 'create' ? '새 차트' : '차트 수정'}
                </span>
                {o.action !== 'create' && (
                  <button disabled={busy} onClick={() => view(o.id)}>
                    차트 이력
                  </button>
                )}
              </div>
            ))}
        </div>
        <div className="checkActions">
          {!!warnings.length && (
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
              />{' '}
              경고 내용을 확인했습니다
            </label>
          )}
          <button disabled={busy} onClick={close}>
            편집 계속
          </button>
          <button className="primary" disabled={!ready} onClick={save}>
            {busy ? '저장 중…' : '변경 사항 저장'}
          </button>
        </div>
      </Modal>
      {history !== undefined && (
        <VersionHistory
          previewOnly
          entry={{
            kind: history ? 'chart' : 'dashboard',
            id: history || board.id,
            name: history ? draft.charts[history].title || history : board.title,
          }}
          token=""
          entries={[]}
          close={() => view(undefined)}
        />
      )}
    </>
  )
}
