import { Profile } from '../Profile'
import { useEffect, useState } from 'react'
import {
  labels,
  loadLibrary,
  readList,
  storeList,
  visit,
  link,
  matches,
  type Board,
  type Entry,
  type Kind,
  type Library,
} from './library'
import ResourceDialog, { type Action } from './ResourceDialog'
import './home.css'

const icons = {
  dashboard: 'M3 3h7v10H3z M14 3h7v6h-7z M3 17h7v4H3z M14 13h7v8h-7z',
  chart: 'M4 3v17h17 M9 15v-4 M14 15V5 M19 15V8',
  dataset: 'M3 6c0-5 18-5 18 0s-18 5-18 0v12c0 5 18 5 18 0V6 M3 12c0 5 18 5 18 0',
  favorites: 'M12 2l3 6.5 7 1-5 5 1.2 7-6.2-3.4-6.2 3.4L7 14.5l-5-5 7-1Z',
  recent: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
}
function Icon({ name, fill = false }: { name: keyof typeof icons; fill?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="19"
      height="19"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.7"
      fill={fill ? 'currentColor' : 'none'}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={icons[name]} />
    </svg>
  )
}
function Thumbnail({ board: d }: { board: Board }) {
  const color = ['#a6b7f6', '#728ce7', '#c4cff9', '#6886de', '#adc2ff']
  return (
    <div className="thumbnail">
      <svg aria-hidden="true" viewBox={`0 0 ${d.canvas.width} ${d.canvas.height}`}>
        {d.panels.map((p, i) => (
          <rect
            key={i}
            x={p.x}
            y={p.y}
            width={p.width}
            height={p.height}
            rx="8"
            fill={color[i % 5]}
          />
        ))}
        {[
          ...(d.texts || []),
          ...(d.filters || []),
          ...(d.datePicker ? [d.datePicker] : []),
        ].map((p, i) => (
          <rect
            key={i}
            x={p.x}
            y={p.y}
            width={p.width}
            height={p.height}
            rx="6"
            fill="#dbe2f6"
          />
        ))}
      </svg>
    </div>
  )
}
const tabs = { ...labels, favorites: '즐겨찾기', recent: '최근 항목' }
type Tab = keyof typeof tabs
const params = new URLSearchParams(location.search)
const tab = (Object.keys(tabs) as Tab[]).find((t) => t === params.get('home')) || 'dashboard'

export default function Home({ account = false }: { account?: boolean }) {
  const [lib, set] = useState<Library>()
  const [error, fail] = useState('')
  const [query, search] = useState('')
  const [stars, star] = useState(() => readList('favorites'))
  const [dialog, open] = useState<{ kind: Kind; action: Action; entry?: Entry }>()

  const [token, unlock] = useState('')
  const [missing, notFound] = useState(false)
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload()
    }
    window.addEventListener('pageshow', restore)
    document.title = tabs[tab] + ' · Flooks'
    loadLibrary('')
      .then((data) => {
        set(data)
        const id = params.get('id')
        if (!id) return
        const entry = data.entries.find((v) => v.kind === tab && v.id === id)
        if (entry) {
          visit(entry.key)
          open({ kind: entry.kind, action: 'detail', entry })
        } else notFound(true)
      })
      .catch((e) => fail(e.message))
    return () => window.removeEventListener('pageshow', restore)
  }, [])
  function close() {
    open(undefined)
    if (params.has('id')) history.replaceState(null, '', '?home=' + tab)
  }
  const all = lib?.entries || []
  const recent = readList('recent')
  function list(k: Tab) {
    if (k === 'recent') return recent.flatMap((key) => all.filter((r) => r.key === key))
    return all.filter((r) => (k === 'favorites' ? stars.includes(r.key) : r.kind === k))
  }
  function toggle(key: string) {
    const next = stars.includes(key) ? stars.filter((k) => k !== key) : [key, ...stars]
    star(next)
    storeList('favorites', next)
  }
  const entries = list(tab).filter((r) => matches(r, query))
  const kind: Kind = tab === 'favorites' || tab === 'recent' ? 'dashboard' : tab
  const locked = kind === 'dataset' && !lib?.admin
  return (
    <div className="library">
      <div className="rail">
        <a href="/" className="wordmark">
          <i>F</i> flooks
        </a>
        {(Object.keys(tabs) as Tab[]).map((t) => (
          <a key={t} href={'?home=' + t} aria-current={tab === t ? 'page' : undefined}>
            <Icon name={t} />
            {tabs[t]}
            <small>{list(t).length}</small>
          </a>
        ))}
        {account && <a href="?home=account">내 계정</a>}
        <a href="/api/docs" className="apiLink">
          REST API 문서 ↗
        </a>
      </div>
      <div className="shelf">
        <div className="shelfHead">
          <h1>{tabs[tab]}</h1>
          {lib?.editor ? (
            locked && account ? (
              <span>읽기 전용</span>
            ) : locked ? (
              <button className="primary" onClick={() => open({ kind, action: 'unlock' })}>
                데이터셋 편집 권한 확인
              </button>
            ) : (
              <>
                {lib.admin && !account && (
                  <button onClick={() => location.reload()}>권한 해제</button>
                )}
                <button onClick={() => open({ kind, action: 'import' })}>JSON 가져오기</button>
                <button className="primary" onClick={() => open({ kind, action: 'create' })}>
                  ＋ 새 {labels[kind]}
                </button>
              </>
            )
          ) : (
            lib && <span>{lib.shared ? '공유받은 항목' : '읽기 전용'}</span>
          )}
          <Profile />{' '}
        </div>
        <div className="shelfHead">
          <label className="search">
            <Icon name="search" />
            <input
              type="search"
              placeholder="이름 또는 ID 검색"
              aria-label="검색"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <span>{entries.length}개</span>
        </div>
        {error ? (
          <p role="alert">{error}</p>
        ) : !lib ? (
          <p>목록을 불러오는 중…</p>
        ) : (
          <>
            {missing && (
              <p role="alert">
                해당 리소스를 찾을 수 없습니다.{' '}
                {account && (
                  <a
                    href={
                      '?home=access&target=' + encodeURIComponent(kind + '/' + params.get('id'))
                    }
                  >
                    권한 요청
                  </a>
                )}
              </p>
            )}
            {!entries.length && (
              <div className="empty">
                {query
                  ? '일치하는 항목이 없습니다.'
                  : tab === 'favorites'
                    ? '별표를 누른 항목이 여기에 표시됩니다.'
                    : tab === 'recent'
                      ? '최근에 열어 본 항목이 여기에 표시됩니다.'
                      : '등록된 항목이 없습니다.'}
              </div>
            )}
            <div className={tab === 'dashboard' ? 'cards' : 'rows'}>
              {entries.map((entry) => {
                const { id, key, kind, name, info } = entry
                const active = stars.includes(key)
                return (
                  <div key={key} className="resource">
                    <a
                      href={link(kind, id)}
                      onClick={(e) => {
                        if (lib.admin && kind === 'dataset' && !e.metaKey && !e.ctrlKey) {
                          e.preventDefault()
                          visit(key)
                          open({ kind, entry, action: 'detail' })
                        }
                      }}
                    >
                      {tab === 'dashboard' ? (
                        <Thumbnail board={entry.data as Board} />
                      ) : (
                        <div className={'badge ' + kind}>
                          <Icon name={kind} />
                        </div>
                      )}
                      <div>
                        <strong>{name}</strong>
                        <code>{id}</code>
                      </div>
                      <span>{info}</span>
                    </a>
                    <div className="rowTools">
                      {account && (
                        <button
                          className="shareButton"
                          aria-label={name + ' 공유'}
                          onClick={() =>
                            location.assign('?home=access&target=' + encodeURIComponent(key))
                          }
                        >
                          공유
                        </button>
                      )}
                      <button
                        aria-pressed={active}
                        aria-label={name + ' 즐겨찾기'}
                        onClick={() => toggle(key)}
                      >
                        <Icon name="favorites" fill={active} />
                      </button>
                      <button
                        aria-label={name + ' 관리'}
                        onClick={() => open({ kind, entry, action: 'detail' })}
                      >
                        •••
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>

            {dialog && (
              <ResourceDialog
                {...dialog}
                lib={lib}
                token={token}
                close={close}
                authorize={async (secret) => {
                  const data = await loadLibrary(secret)
                  if (!data.admin) throw Error('서버에서 데이터셋 쓰기를 활성화하세요.')
                  unlock(secret)
                  set(data)
                  close()
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  )
}
