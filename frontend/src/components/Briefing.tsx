import { useState } from 'react'
import { api } from '../api'
import type { Config } from '../types'
import type { ViewState } from '../utils/analysis'
import './briefing.css'

type Schedule = {
  chart: string
  group: string
  zone: string
  days: number[]
  at: string
  hours: number
  limitMiB: number
  dailyMiB: number
  filters: Record<string, string[]>
}
type Settings = {
  options: Record<string, string[]>
  schedule?: Schedule
  next?: string
  reason?: string
}
export default function Briefing({ config, state }: { config: Config; state: ViewState }) {
  const { dashboard: d, charts, datasets } = config
  const [settings, set] = useState<Settings>()
  const [form, edit] = useState<Schedule>()
  const [busy, wait] = useState(false)
  const [message, notify] = useState('')
  const filters = Object.fromEntries(
    d.filters.map((f) => [f.id, state.sel.filters[f.id] ?? []]),
  )
  const pinned =
    state.frame.interval ||
    state.frame.cross.length ||
    d.filters.some((f) => datasets[f.dataset]?.dateField === f.field && filters[f.id].length)
  const label = (id: string) => {
    const a = charts[id]
    return a?.title || datasets[a?.dataset]?.metrics[a?.metric]?.label || id
  }
  async function load(action?: string) {
    wait(true)
    notify('')
    try {
      const data = await api<Settings>(
        'notifications?schedules=' + encodeURIComponent(d.id),
        action
          ? { action, schedule: action === 'schedule' ? { ...form, filters } : undefined }
          : undefined,
      )
      set(data)
      const ids = Object.keys(data.options)
      const chart = ids.find((id) => /결제금액|매출액/.test(label(id))) || ids[0]
      edit(
        data.schedule ||
          (chart
            ? {
                chart,
                group: data.options[chart][0] || '',
                zone: d.timezone,
                days: [1, 2, 3, 4, 5],
                at: '09:00',
                hours: 24,
                limitMiB: 1024,
                dailyMiB: 2048,
                filters,
              }
            : undefined),
      )
      if (action)
        notify(action === 'schedule' ? '예약을 저장했습니다.' : '예약을 해제했습니다.')
    } catch {
      notify('예약을 처리하지 못했습니다. 권한과 시간대, 예산 설정을 확인하세요.')
    } finally {
      wait(false)
    }
  }
  return (
    <details
      className="briefSettings"
      onToggle={(e) => {
        if (e.currentTarget.open && !settings && !busy) void load()
      }}
    >
      <summary>예약 점검 · 개인 브리핑</summary>
      {settings?.reason && <p>최근 점검 · {settings.reason}</p>}
      {settings?.next && settings.schedule && (
        <div className="briefNext">
          <b>
            다음 점검 ·{' '}
            {new Date(settings.next).toLocaleString('ko-KR', {
              timeZone: settings.schedule.zone,
            })}
          </b>
          <small>
            {label(settings.schedule.chart)} · {settings.schedule.zone}
          </small>
          <small>
            {d.filters
              .flatMap((f) =>
                settings.schedule?.filters[f.id]?.length
                  ? [
                      datasets[f.dataset].dimensions[f.field].label +
                        ' · ' +
                        settings.schedule.filters[f.id].join(', '),
                    ]
                  : [],
              )
              .join(' / ') || '전체 필터'}
          </small>
          <button disabled={busy} onClick={() => load('unschedule')}>
            예약 해제
          </button>
        </div>
      )}
      {settings && !form && <p>기준 기간에 연결된 기간 조회용 숫자 카드가 필요합니다.</p>}
      {form && settings && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void load('schedule')
          }}
        >
          <p>
            현재 필터를 서버에 저장하고 전일과 전전일을 비교합니다. 대시보드마다 개인 예약 한
            개를 설정할 수 있습니다.
          </p>
          <fieldset disabled={busy}>
            <label>
              점검 카드
              <select
                value={form.chart}
                onChange={(e) =>
                  edit({
                    ...form,
                    chart: e.target.value,
                    group: settings.options[e.target.value][0] || '',
                  })
                }
              >
                {Object.keys(settings.options).map((k) => (
                  <option key={k} value={k}>
                    {label(k)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              변동 상위 5개
              <select
                value={form.group}
                onChange={(e) => edit({ ...form, group: e.target.value })}
              >
                <option value="">총액만</option>
                {settings.options[form.chart]?.map((k) => (
                  <option key={k} value={k}>
                    {datasets[charts[form.chart].dataset].dimensions[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              첫 실행 시각
              <input
                type="time"
                required
                value={form.at}
                onChange={(e) => edit({ ...form, at: e.target.value })}
              />
            </label>
            <label>
              실행 주기
              <select
                value={form.hours}
                onChange={(e) => edit({ ...form, hours: +e.target.value })}
              >
                {[24, 12, 6, 3, 1].map((h) => (
                  <option key={h} value={h}>
                    {h === 24 ? '하루 한 번' : h + '시간마다'}
                  </option>
                ))}
              </select>
            </label>
            <label className="briefWide">
              시간대
              <input
                required
                value={form.zone}
                placeholder="Asia/Seoul"
                onChange={(e) => edit({ ...form, zone: e.target.value })}
              />
            </label>
            <div className="briefDays briefWide">
              {[1, 2, 3, 4, 5, 6, 0].map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-pressed={form.days.includes(n)}
                  onClick={() =>
                    edit({
                      ...form,
                      days: form.days.includes(n)
                        ? form.days.filter((x) => x !== n)
                        : [...form.days, n],
                    })
                  }
                >
                  {'일월화수목금토'[n]}
                </button>
              ))}
            </div>
            <label>
              회당 상한 (MiB)
              <input
                type="number"
                min="1"
                required
                value={form.limitMiB || ''}
                onChange={(e) => edit({ ...form, limitMiB: +e.target.value })}
              />
            </label>
            <label>
              일별 예산 (MiB)
              <input
                type="number"
                min="1"
                required
                value={form.dailyMiB || ''}
                onChange={(e) => edit({ ...form, dailyMiB: +e.target.value })}
              />
            </label>
          </fieldset>
          <small>
            선택한 요일의 자정 전까지 반복합니다. BigQuery 비용이 발생할 수 있으며 예산 초과 시
            조회를 건너뜁니다.
          </small>
          {pinned ? (
            <p>날짜 필터, 구간 선택과 교차 필터를 해제한 뒤 예약하세요.</p>
          ) : (
            <button className="primary" disabled={busy || !form.days.length}>
              {settings.next ? '현재 조건으로 예약 변경' : '현재 조건으로 예약'}
            </button>
          )}
        </form>
      )}
      <small role="status">{busy ? '처리 중…' : message}</small>
    </details>
  )
}
