import Audit from './Audit'
import { useContext, useState, useEffect } from 'react'
import { api } from './api'
import { AccountContext, Profile, roles } from './Profile'
import './access.css'

type Rule = {
  level: number
  direct: number
  owner?: string
  force?: boolean
  limits?: Record<string, number>
  requests?: Record<string, number>
  members?: Record<string, number>
  reportViews?: Record<string, string[]>
  requested?: number
}
export type AccessList = Record<string, Rule>
export function canShareBoard(list: AccessList, id: string) {
  const rule = list['dashboard/' + id]
  return !!rule && rule.direct >= (rule.limits?.grant ?? 5)
}

function ReportGrant({ id, list }: { id: string; list: AccessList }) {
  const [items, set] = useState<{ id: string; title: string }[]>()
  const [error, fail] = useState(false)
  useEffect(() => {
    api<{ dashboards: { id: string; title: string }[] }>('reports/' + id + '?view=navigation')
      .then((index) => set(index.dashboards))
      .catch(() => fail(true))
  }, [id])
  const [selected, select] = useState<string[]>([])
  const allowed =
    items?.filter((item) => canShareBoard(list, item.id)).map((item) => item.id) || []
  return (
    <div className="reportGrant">
      <strong>원본 대시보드 조회 권한도 부여</strong>
      <p>
        기본값은 리포트만 공유합니다. 기존 수신자에게 대시보드를 추가 공유하면 리포트 역할은
        유지됩니다. 리포트 공유 해제 시 이 경로의 권한만 회수됩니다.
      </p>
      {error ? (
        <p role="alert">목록을 불러오지 못했습니다.</p>
      ) : !items ? (
        '불러오는 중…'
      ) : (
        <>
          <button
            type="button"
            disabled={!allowed.length}
            onClick={() => select(selected.length === allowed.length ? [] : allowed)}
          >
            {allowed.length && selected.length === allowed.length
              ? '선택 해제'
              : '공유 가능한 항목 전체 선택'}
          </button>{' '}
          · {selected.length}개 선택
          {items.map((item) => (
            <label key={item.id}>
              <input
                type="checkbox"
                name="dashboards"
                value={item.id}
                disabled={!allowed.includes(item.id)}
                checked={selected.includes(item.id)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...selected, item.id]
                      : selected.filter((k) => k !== item.id),
                  )
                }
              />
              {item.title || item.id}{' '}
              <small>
                {item.id}
                {!allowed.includes(item.id) && ' · 공유 권한 없음'}
              </small>
            </label>
          ))}
        </>
      )}
    </div>
  )
}

const names: Record<string, string> = {
  report: '리포트',
  dashboard: '대시보드',
  dataset: '데이터셋',
  chart: '차트',
  group: '그룹',
}
const capabilities: Record<string, string> = {
  approve: '승인·거절',
  grant: '권한 부여',
  remove: '권한 회수',
  force: '2단계 인증 강제',
}
function title(k: string) {
  if (k === 'group/default') return '기본 그룹'
  const [type, id] = k.split('/')
  return names[type] + ' · ' + id
}
export function OwnerSelect({
  list,
  value,
  set,
}: {
  list?: AccessList
  value: string
  set: (v: string) => void
}) {
  if (!list) return null
  return (
    <label>
      소유자
      <select aria-label="소유자" value={value} onChange={(e) => set(e.target.value)}>
        <option value="">나</option>
        {Object.keys(list)
          .filter((k) => k.startsWith('group/') && list[k].level >= 2)
          .map((k) => (
            <option key={k} value={k}>
              {title(k)}
            </option>
          ))}
      </select>
    </label>
  )
}
export default function Access() {
  const user = useContext(AccountContext).user!
  const [list, set] = useState<AccessList>({})
  const [key, choose] = useState(
    new URLSearchParams(location.search).get('target') || 'group/default',
  )
  const [search, find] = useState('')
  const [error, fail] = useState('')
  const [message, say] = useState('')
  const [busy, wait] = useState(false)
  const rule = list[key]
  const group = key.startsWith('group/')
  const me = rule?.direct || 0
  const can = (op: string) => me >= (rule?.limits?.[op] || 5)
  const levels = (max = 3) =>
    roles.slice(1, max + 1).map((role, i) => (
      <option key={role} value={i + 1}>
        {role}
      </option>
    ))
  async function run(
    action?: string,
    subject = '',
    level = 0,
    extra: object = {},
    target = key,
  ) {
    wait(true)
    fail('')
    say('')
    try {
      const result = await api<AccessList>(
        'access',
        action ? { action, key: target, subject, level, ...extra } : undefined,
      )
      set(result)
      if (action) {
        say('변경사항을 저장했습니다.')
        choose(target)
      }
      if (action === 'force' && result[target]?.force && result[target]?.level)
        location.replace('/')
      if (action === 'transfer') location.reload()
    } catch {
      fail('대상, 가입 상태 및 권한을 확인하세요. 소유자는 먼저 소유권을 양도해야 합니다.')
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    run()
  }, [])
  function submit(form: HTMLFormElement) {
    const data = new FormData(form)
    const field = (id: string) => String(data.get(id) || '').trim()
    return { field, level: Number(field('level')) }
  }
  return (
    <div className="accounts accessPage">
      <div className="accessBody">
        <div className="accountRow">
          <a href="/">← Flooks 홈</a>
          <Profile />
        </div>
        <h1>그룹 및 권한</h1>
        <p>기본 그룹에 가입한 뒤 그룹별 역할과 리소스 접근 권한을 관리할 수 있습니다.</p>
        <div className="accessGrid">
          <aside className="accountCard">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const { field } = submit(e.currentTarget)
                if (field('name')) run('create', '', 0, {}, 'group/' + field('name'))
              }}
            >
              <div className="accountRow">
                <input
                  required
                  maxLength={30}
                  name="name"
                  placeholder="새 그룹 이름"
                  aria-label="새 그룹 이름"
                />
                <button disabled={busy}>만들기</button>
              </div>
            </form>
            <input
              aria-label="그룹 및 리소스 검색"
              type="search"
              placeholder="그룹 및 리소스 검색"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
            <div className="accessList">
              {Object.keys(list)
                .sort(
                  (a, b) =>
                    Number(b.startsWith('group/')) - Number(a.startsWith('group/')) ||
                    a.localeCompare(b),
                )
                .filter((k) => title(k).includes(search))
                .map((k) => (
                  <button
                    key={k}
                    aria-pressed={key === k}
                    onClick={() => {
                      choose(k)
                      fail('')
                      say('')
                    }}
                  >
                    {title(k)} <small>{Object.keys(list[k].requests || {}).length || ''}</small>
                  </button>
                ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const { field } = submit(e.currentTarget)
                choose(field('type') + '/' + field('id'))
              }}
            >
              <div className="accountRow">
                <select name="type" aria-label="요청 대상 종류">
                  {Object.entries(names).map(([id, n]) => (
                    <option key={id} value={id}>
                      {n}
                    </option>
                  ))}
                </select>
                <input name="id" required placeholder="ID 또는 그룹명" />
                <button>찾기</button>
              </div>
            </form>
          </aside>
          <fieldset disabled={busy} key={key}>
            <div className="accountCard">
              <h2>{title(key)}</h2>
              {rule && key.startsWith('report/') && (
                <a href={'?report=' + encodeURIComponent(key.slice(7))}>리포트 열기</a>
              )}
              {!group && rule && (
                <button
                  onClick={async () => {
                    const [kind, id] = key.split('/')
                    const path =
                      kind === 'dashboard' || kind === 'report'
                        ? '?' + kind + '=' + id
                        : '?home=' + kind + '&id=' + id
                    try {
                      await navigator.clipboard.writeText(new URL(path, location.href).href)
                      say('링크를 복사했습니다.')
                    } catch {
                      fail('링크를 복사할 수 없습니다.')
                    }
                  }}
                >
                  링크 복사
                </button>
              )}
              <p>
                내 권한 · {roles[rule?.level || 0]}{' '}
                {rule?.owner &&
                  ' / 소유자 · ' +
                    (rule.owner.startsWith('group/') ? title(rule.owner) : rule.owner)}
              </p>
              {me >= 3 && (
                <Audit scope={key} all={list['group/default']?.direct === 4} revision={rule} />
              )}
              {error && <p role="alert">{error}</p>}
              {message && <p role="status">{message}</p>}
              {key !== 'group/default' && me < 3 && (
                <form
                  className="accountRow"
                  onSubmit={(e) => {
                    e.preventDefault()
                    run('request', '', submit(e.currentTarget).level)
                  }}
                >
                  <select name="level" aria-label="요청 역할">
                    {levels().slice(me)}
                  </select>
                  <button className="action">권한 요청</button>
                  {!!rule?.requested && <small>{roles[rule.requested]} 승인 대기</small>}
                </form>
              )}
              {rule?.requests && (
                <>
                  <h3>승인 대기</h3>
                  {!Object.keys(rule.requests).length && <p>대기 중인 요청이 없습니다.</p>}
                  {Object.entries(rule.requests).map(([email, n]) => (
                    <div className="accountRow" key={email}>
                      <span>
                        {email} · {roles[n]}
                      </span>
                      <button disabled={n > me} onClick={() => run('approve', email)}>
                        승인
                      </button>
                      <button onClick={() => run('reject', email)}>거절</button>
                    </div>
                  ))}
                </>
              )}
              {can('grant') && (
                <>
                  <h3>권한 부여</h3>
                  <form
                    key={JSON.stringify(rule.members) + JSON.stringify(rule.reportViews)}
                    onSubmit={(e) => {
                      e.preventDefault()
                      const { field, level } = submit(e.currentTarget)
                      const who = field('who')
                      const dashboards = new FormData(e.currentTarget)
                        .getAll('dashboards')
                        .map(String)
                      if (key.startsWith('report/')) {
                        const existing =
                          rule.members?.[who.startsWith('group/') ? who : who.toLowerCase()]
                        if (existing && dashboards.length) {
                          if (
                            confirm(
                              who +
                                ' · 기존 역할 유지 (' +
                                roles[existing] +
                                ')\n조회 추가 · ' +
                                dashboards.join(', ') +
                                '\n선택한 대시보드를 추가 공유할까요?',
                            )
                          )
                            run('shareDashboards', who, 0, { dashboards })
                          return
                        }
                        const affected = dashboards.length
                          ? '조회 추가 · ' + dashboards.join(', ')
                          : '원본 접근 권한 유지'
                        if (
                          !confirm(
                            who +
                              ' · ' +
                              roles[level] +
                              '\n' +
                              affected +
                              '\n공유 설정을 적용할까요?',
                          )
                        )
                          return
                      }
                      run('grant', who, level, dashboards.length ? { dashboards } : {})
                    }}
                  >
                    {key.startsWith('report/') && me >= 3 && (
                      <ReportGrant id={key.slice(7)} list={list} />
                    )}
                    <div className="accountRow">
                      <input
                        required
                        list="groupNames"
                        name="who"
                        placeholder={group ? '가입 이메일' : '가입 이메일 또는 그룹 선택'}
                        aria-label="대상 사용자 또는 그룹"
                      />
                      <datalist id="groupNames">
                        {!group &&
                          Object.keys(list)
                            .filter((k) => k.startsWith('group/'))
                            .map((k) => (
                              <option key={k} value={k}>
                                {title(k)}
                              </option>
                            ))}
                      </datalist>
                      <select name="level" aria-label="부여 역할">
                        {levels(Math.min(3, me))}
                      </select>
                      <button className="action">부여</button>
                    </div>
                  </form>
                </>
              )}
              {rule?.members &&
                Object.entries(rule.members).map(([who, n]) => (
                  <div className="accountRow entry" key={who}>
                    <span>
                      {who} · {roles[n]}
                      {rule.reportViews?.[who]?.length && (
                        <small> · 조회 공유 {rule.reportViews[who].join(', ')}</small>
                      )}
                    </span>
                    {who !== user.email && n <= me && can('remove') && (
                      <button
                        onClick={() =>
                          confirm(
                            who +
                              ' 권한을 회수할까요?' +
                              (rule.reportViews?.[who]
                                ? '\n이 리포트를 통한 조회 권한 회수 · ' +
                                  rule.reportViews[who].join(', ')
                                : ''),
                          ) && run('remove', who)
                        }
                      >
                        회수
                      </button>
                    )}
                  </div>
                ))}
              {group && !!me && (
                <>
                  <h3>이메일 2단계 인증</h3>
                  <button
                    disabled={!can('force')}
                    onClick={() =>
                      confirm(
                        '그룹 인증 정책을 변경할까요? 강제하면 구성원의 모든 세션과 토큰이 종료됩니다.',
                      ) && run('force', '', 0, { force: !rule.force })
                    }
                  >
                    {rule.force ? '강제 해제' : '그룹 전체에 강제'}
                  </button>
                </>
              )}
              {me === 4 && (
                <>
                  <h3>관리 권한 위임</h3>
                  <form
                    key={JSON.stringify(rule.limits)}
                    onSubmit={(e) => {
                      e.preventDefault()
                      const { field } = submit(e.currentTarget)
                      run('limits', '', 0, {
                        limits: Object.fromEntries(
                          Object.keys(capabilities).map((k) => [k, Number(field(k) || 3)]),
                        ),
                      })
                    }}
                  >
                    {Object.entries(capabilities)
                      .filter(([k]) => group || k !== 'force')
                      .map(([k, n]) => (
                        <div className="accountRow" key={k}>
                          {n}
                          <select aria-label={n} name={k} defaultValue={rule.limits![k]}>
                            {levels(4)}
                          </select>{' '}
                          이상
                        </div>
                      ))}
                    <button className="action">위임 설정 저장</button>
                  </form>
                  <h3>소유권 양도</h3>
                  <form
                    className="accountRow"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const { field } = submit(e.currentTarget)
                      if (confirm('양도하면 기존 소유자는 관리자가 됩니다. 계속할까요?'))
                        run('transfer', field('who'))
                    }}
                  >
                    {group ? (
                      <select required name="who" aria-label="새 소유자">
                        <option value="">구성원 선택</option>
                        {Object.keys(rule.members || {}).map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required
                        list="groupNames"
                        name="who"
                        placeholder="가입 이메일 또는 그룹"
                      />
                    )}
                    <button>양도</button>
                  </form>
                </>
              )}
            </div>
          </fieldset>
        </div>
      </div>
    </div>
  )
}
