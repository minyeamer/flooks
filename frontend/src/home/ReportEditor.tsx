import { useEffect, useState } from 'react'
import ReportBindings, { conditionBoards, bindingErrors } from './ReportBindings'
import Modal from '../components/Modal'
import { api } from '../api'
import { Icon } from './Navigation'
import {
  matches,
  reportIcons,
  type Entry,
  type Library,
  type Report,
  type ReportItem,
} from './library'
import { canShareBoard } from '../Access'
import './reportEditor.css'

type Row = ReportItem & { id: string; recipients?: string[] }

export default function ReportEditor({
  lib,
  entry,
  close,
}: {
  lib: Library
  entry?: Entry
  close: () => void
}) {
  const original = entry?.data as Report | undefined
  const rule = entry && lib.access?.[entry.key]
  const level = rule?.direct ?? (lib.access ? 0 : 4)
  const editable = lib.editor && (!entry || level >= 2)
  const [ready, allow] = useState(!entry || !lib.access || !editable)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [id, identify] = useState(original?.id || '')
  const [title, rename] = useState(original?.title || '')
  const [query, search] = useState('')
  const [drag, dragging] = useState('')
  const [over, highlight] = useState('')
  const [expanded, expand] = useState('')
  const [rows, set] = useState<Row[]>(
    () => original?.dashboards.map((id) => ({ id, ...original.items?.[id] })) || [],
  )
  const [bindings, bind] = useState(original?.bindings || [])
  const targets = conditionBoards(lib, rows)
  const errors = bindingErrors(targets, bindings)
  const boards = lib.entries.filter((e) => e.kind === 'dashboard')
  const names = new Map(boards.map((e) => [e.id, e.name]))
  const removed =
    original?.dashboards.filter((key) => !rows.some((row) => row.id === key)) || []
  const impact = Object.entries(rule?.reportViews || {}).flatMap(([who, ids]) =>
    ids.filter((key) => removed.includes(key)).map((key) => who + ' · ' + names.get(key)),
  )
  const recipients =
    rule && level >= Math.max(3, rule.limits?.grant ?? 4) ? Object.keys(rule.members || {}) : []
  const visible = boards.filter((e) => matches(e, query))

  useEffect(() => {
    if (!ready && original)
      api('reports/' + original.id + '?view=edit')
        .then(() => allow(true))
        .catch(() =>
          fail('모든 원본 대시보드를 조회할 수 있어야 편집할 수 있습니다. 권한을 확인하세요.'),
        )
  }, [original, ready])

  function change(key: string, update: Partial<Row>) {
    set(rows.map((r) => (r.id === key ? { ...r, ...update } : r)))
  }
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= rows.length || from === to) return
    const next = rows.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    set(next)
  }
  async function save(remove = false) {
    fail('')
    if (
      remove &&
      !confirm(
        '리포트와 이 리포트에서 부여한 조회 권한을 삭제할까요? 원본 대시보드는 유지됩니다.',
      )
    )
      return
    if (!remove && (!title.trim() || !/^[a-zA-Z_]\w*$/.test(id))) {
      fail('이름과 ID를 입력하세요. ID는 영문 또는 밑줄로 시작하며 숫자도 사용할 수 있습니다.')
      return
    }
    const items = Object.fromEntries(
      rows.map(({ id, label, icon, section }) => [
        id,
        {
          label: label?.trim() || undefined,
          icon: icon || undefined,
          section: section?.trim() || undefined,
        },
      ]),
    )
    const data = { id, title: title.trim(), dashboards: rows.map((r) => r.id), items, bindings }
    const shares = Object.fromEntries(
      recipients.flatMap((who) => {
        const ids = rows.filter((r) => r.recipients?.includes(who)).map((r) => r.id)
        return ids.length ? [[who, ids]] : []
      }),
    )
    wait(true)
    try {
      await api('batch', {
        revision: lib.revision,
        operations: [
          {
            resource: 'report',
            action: remove ? 'delete' : entry ? 'replace' : 'create',
            id,
            data: remove ? undefined : data,
          },
        ],
        reportShares: remove ? undefined : shares,
      })
      location.replace('?home=report')
    } catch (e) {
      const reason = (e as Error).message
      fail(
        reason.includes('already exists')
          ? '이미 사용 중인 ID입니다.'
          : reason.includes('changed')
            ? '설정이 변경되었습니다. 새로고침 후 다시 시도하세요.'
            : '저장하지 못했습니다. 원본과 공유 권한을 확인하세요. ' + reason,
      )
      wait(false)
    }
  }
  return (
    <Modal
      className="reportEditor"
      aria-labelledby="reportHeading"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="reHead">
        <h2 id="reportHeading">
          {entry ? (editable ? '리포트 편집' : '리포트 정보') : '새 리포트'}
        </h2>
        <button disabled={busy} aria-label="닫기" onClick={close}>
          ✕
        </button>
      </div>
      <datalist id="reportSections">
        {[...new Set(rows.map((r) => r.section).filter(Boolean))].map((section) => (
          <option key={section} value={section} />
        ))}
      </datalist>
      <fieldset disabled={busy || !editable || !ready}>
        <div className="reIdentity">
          <label>
            리포트 이름
            <input
              value={title}
              onChange={(e) => rename(e.target.value)}
              placeholder="예시 · 주간 매출"
            />
          </label>
          <label>
            리포트 ID
            <input
              value={id}
              disabled={!!entry}
              onChange={(e) => identify(e.target.value.trim())}
              placeholder="weekly_sales"
            />
          </label>
        </div>
        <div className="reGrid">
          {editable && (
            <div className="rePick">
              <h3>대시보드 추가</h3>
              <input
                type="search"
                aria-label="대시보드 검색"
                placeholder="이름 또는 ID 검색"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <div className="reResults">
                {!visible.length && <p>일치하는 대시보드가 없습니다.</p>}
                {visible.map((board) => {
                  const used = rows.some((r) => r.id === board.id)
                  return (
                    <button
                      key={board.id}
                      disabled={used}
                      onClick={() => {
                        set([...rows, { id: board.id, ...original?.items?.[board.id] }])
                        expand(board.id)
                      }}
                    >
                      <Icon name="dashboard" />
                      <span>
                        {board.name}
                        <small>{board.id}</small>
                      </span>
                      {used ? '✓' : '＋'}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className="reOrder">
            <h3>탐색 목록 · {rows.length}</h3>
            {editable && (
              <small>
                항목을 눌러 표시 설정을 변경하세요. 순서는 화살표, 드래그 또는 Alt + ↑ ↓로 바꿀
                수 있습니다.
              </small>
            )}
            {!rows.length && <p>연결된 대시보드가 없습니다.</p>}
            {rows.map((row, i) => {
              const key = row.id
              const name = names.get(key) || key
              const added = !original?.dashboards.includes(key)
              return (
                <div
                  key={key}
                  className="reItem"
                  data-drop={drag && drag !== key && over === key ? true : undefined}
                  onDragOver={(e) => {
                    if (drag) {
                      e.preventDefault()
                      highlight(key)
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    move(
                      rows.findIndex((r) => r.id === drag),
                      i,
                    )
                    dragging('')
                  }}
                >
                  <div className="reLine">
                    <button
                      className="reLabel"
                      draggable={editable && ready && !busy}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', key)
                        dragging(key)
                      }}
                      onDragEnd={() => {
                        dragging('')
                        highlight('')
                      }}
                      aria-expanded={expanded === key}
                      onClick={() => expand(expanded === key ? '' : key)}
                      onKeyDown={(e) => {
                        if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
                        e.preventDefault()
                        move(i, i + (e.key === 'ArrowUp' ? -1 : 1))
                      }}
                    >
                      <Icon name={row.icon || 'dashboard'} />
                      <span>
                        {row.label || name}
                        <small>{[row.section, key].filter(Boolean).join(' · ')}</small>
                      </span>
                      {expanded === key ? '⌃' : '⌄'}
                    </button>
                    {editable && (
                      <>
                        <button
                          aria-label={name + ' 위로'}
                          disabled={!i}
                          onClick={() => move(i, i - 1)}
                        >
                          ↑
                        </button>
                        <button
                          aria-label={name + ' 아래로'}
                          disabled={i === rows.length - 1}
                          onClick={() => move(i, i + 1)}
                        >
                          ↓
                        </button>
                        <button
                          aria-label={name + ' 연결 해제'}
                          onClick={() => {
                            set(rows.filter((r) => r.id !== key))
                            bind(
                              bindings.flatMap((b) => {
                                if (!b.targets[key]) return [b]
                                const targets = { ...b.targets }
                                delete targets[key]
                                return Object.keys(targets).length < 2
                                  ? []
                                  : [{ ...b, targets }]
                              }),
                            )
                          }}
                        >
                          ✕
                        </button>
                      </>
                    )}
                  </div>
                  {expanded === key && (
                    <div className="reFields">
                      <label>
                        표시 이름
                        <input
                          placeholder={name}
                          value={row.label || ''}
                          onChange={(e) => change(key, { label: e.target.value })}
                        />
                      </label>
                      <label>
                        섹션
                        <input
                          placeholder="섹션 없음"
                          list="reportSections"
                          value={row.section || ''}
                          onChange={(e) => change(key, { section: e.target.value })}
                        />
                      </label>
                      <label>
                        아이콘
                        <select
                          value={row.icon || 'dashboard'}
                          onChange={(e) => change(key, { icon: e.target.value as Row['icon'] })}
                        >
                          {Object.entries(reportIcons).map(([v, label]) => (
                            <option key={v} value={v}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      {added && !!recipients.length && (
                        <div className="reRecipients">
                          <strong>새 대시보드 조회 권한 추가</strong>
                          {canShareBoard(lib.access!, key) ? (
                            recipients.map((who) => (
                              <label key={who}>
                                <input
                                  type="checkbox"
                                  checked={!!row.recipients?.includes(who)}
                                  onChange={(e) =>
                                    change(key, {
                                      recipients: e.target.checked
                                        ? [...(row.recipients || []), who]
                                        : row.recipients?.filter((v) => v !== who),
                                    })
                                  }
                                />
                                {who}
                              </label>
                            ))
                          ) : (
                            <p>이 원본의 공유 권한이 없습니다.</p>
                          )}
                          <small>선택하지 않은 사용자와 그룹은 기존 권한이 유지됩니다.</small>
                        </div>
                      )}
                    </div>
                  )}
                  {!!row.recipients?.length && (
                    <small className="reNotice">조회 추가 · {row.recipients.join(', ')}</small>
                  )}
                </div>
              )
            })}
            {!!removed.length && (
              <p>
                연결 해제 · {removed.map((k) => names.get(k)).join(', ')}
                <br />
                원본은 유지되며 이 리포트를 통한 조회 권한은 회수됩니다.
              </p>
            )}
            {impact.map((line) => (
              <small key={line}>회수 · {line}</small>
            ))}
          </div>
        </div>
        <ReportBindings
          boards={targets}
          bindings={bindings}
          set={bind}
          errors={errors}
          editable={editable}
        />
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="reActions">
        {entry && lib.editor && level >= 3 && (
          <button className="reDelete" disabled={busy} onClick={() => save(true)}>
            리포트 삭제
          </button>
        )}
        <button disabled={busy} onClick={close}>
          {editable ? '취소' : '닫기'}
        </button>
        {editable && (
          <button
            className="primary"
            disabled={!ready || busy || errors.some(Boolean)}
            onClick={() => save()}
          >
            {busy ? '저장 중…' : '저장'}
          </button>
        )}
      </div>
    </Modal>
  )
}
