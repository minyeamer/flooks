import { slots } from './fieldEdit'
import { readFields } from './gallery'
import { useState, useId } from 'react'
import type { Definition, Row } from '../types'
import { seriesColor } from '../utils/chart'
import { circular, normalized } from '../utils/graph'
import type { Draft } from './model'
import './styleTools.css'

export function colorField(c: Definition) {
  return c.type === 'line'
    ? c.series
    : c.type === 'bar' && (circular(c.graph) || (c.metrics.length === 1 && c.graph !== 'trend'))
      ? c.x
      : ''
}

export function ColorPins({
  draft,
  commit,
  c,
  rows,
  label,
}: {
  draft: Draft
  commit: (d: Draft) => void
  c: Definition
  rows: Row[]
  label: string
}) {
  const id = useId()
  const [name, set] = useState('')
  const key = colorField(c)
  const values = draft.dimensionColors?.[key] || {}
  const options = [
    ...new Set(
      rows
        .map((r) => r[key])
        .filter((v) => v != null)
        .map(String),
    ),
  ]
  const update = (name: string, color?: string) => {
    const next = { ...values }
    if (color) next[name] = color
    else delete next[name]
    commit({ ...draft, dimensionColors: { ...draft.dimensionColors, [key]: next } })
  }
  return (
    <section className="colorPins">
      <h4>고정 색상 · {label}</h4>
      <p>대시보드 공통 · 같은 측정기준의 값에 우선 적용됩니다. 모바일에도 반영됩니다.</p>
      <form
        className="styleField"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !Object.hasOwn(values, name.trim())) {
            update(name.trim(), seriesColor(c, name.trim()))
            set('')
          }
        }}
      >
        <label>
          항목 이름
          <input
            list={id}
            value={name}
            placeholder="예: 브랜드명"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <datalist id={id}>
          {options.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <button disabled={!name.trim() || Object.hasOwn(values, name.trim())}>색상 고정</button>
      </form>
      {Object.entries(values).map(([k, color]) => (
        <div className="styleField" key={k}>
          <label>
            {k}
            <input
              aria-label={k + ' 고정 색상'}
              type="color"
              value={color}
              onChange={(e) => update(k, e.target.value)}
            />
          </label>
          <button onClick={() => update(k)}>해제</button>
        </div>
      ))}
    </section>
  )
}

export function Goal({
  c,
  update,
}: {
  c: Definition
  update: (v: Partial<Definition>) => void
}) {
  const pct = normalized(c.graph) || !!c.denominator
  const goal = c.targetLine || { enabled: false, value: pct ? 1 : 0 }
  const change = (v: Partial<typeof goal>) => update({ targetLine: { ...goal, ...v } })
  return (
    <section className="goalSettings">
      <label className="flag">
        <input
          type="checkbox"
          checked={goal.enabled}
          onChange={(e) => change({ enabled: e.target.checked })}
        />
        목표선 표시
      </label>
      {goal.enabled && (
        <>
          <div className="goalFields">
            <label>
              목표값{pct ? ' (%)' : ''}
              <input
                key={String(goal.value)}
                type="number"
                step="any"
                min={pct ? 0 : undefined}
                max={pct ? 100 : undefined}
                defaultValue={pct ? goal.value * 100 : goal.value}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
                onBlur={(e) => {
                  const input = e.target
                  if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
                    input.value = input.defaultValue
                    return
                  }
                  change({ value: input.valueAsNumber / (pct ? 100 : 1) })
                }}
              />
            </label>
            <label>
              선 색상
              <input
                type="color"
                value={goal.color || '#e05463'}
                onChange={(e) => change({ color: e.target.value })}
              />
            </label>
          </div>
          <label>
            목표선 이름
            <input
              placeholder="목표"
              maxLength={40}
              value={goal.label || ''}
              onChange={(e) => change({ label: e.target.value })}
            />
          </label>
          <small>
            {pct ? '0~100% 범위에서 입력하세요.' : '첫 번째 수치 축의 원래 단위로 입력하세요.'}
          </small>
        </>
      )}
    </section>
  )
}

export function SettingsSearch({
  c,
  switchTab,
}: {
  c: Definition
  switchTab: (tab: string) => void
}) {
  const [query, set] = useState('')
  const plot = c.type === 'bar' || c.type === 'line',
    table = c.type === 'table' || c.type === 'pivot'
  const card = c.type === 'scorecard'
  const groups: Record<string, string[]> = {
    데이터: [
      '차트 유형 변경',
      '제목',
      '데이터셋',
      '고정 조건',
      ...(!card ? ['상세 분석 경로'] : []),
      '데이터 미리보기',
      '자동 미리보기',
      ...slots(readFields(c)).map((group) => group.label),
      ...(card ? ['숫자 형식', '비교', '소수 자릿수'] : ['최근 일수']),
      ...(c.type === 'line' ? ['나머지 합산'] : []),
      ...(plot || c.type === 'pivot' ? ['상위 개수'] : []),
      ...(table || c.type === 'bar' ? ['정렬 기준', '방향'] : []),
      ...(table ? ['조회 설정', '합계 표시'] : []),
      ...(c.type === 'table' ? ['페이지당 행'] : []),
    ],
    스타일: [
      '스타일 복사',
      '스타일 붙여넣기',
      '서식 가져오기',
      '스타일 프리셋',
      '제목 크기',
      '안쪽 여백',
      '배경색',
      '대상 열',
      '표시 형식',
      ...(table || card ? ['조건부 서식'] : []),
      ...(table ? ['열 서식'] : []),
      ...(c.type === 'table' ? ['최소 행 높이'] : []),
      ...(c.type === 'line' ? ['세로축 형식', '툴팁', '월/일 표시'] : []),
      ...(plot
        ? [
            '시리즈 색상',
            '범례 위치',
            ...(!circular(c.graph) ? ['목표선 표시'] : []),
            ...(colorField(c) ? ['고정 색상'] : []),
          ]
        : ['글자색', ...(card ? ['숫자 크기', '비교 크기'] : ['본문 크기'])]),
    ],
    배치: ['X', 'Y', '너비', '높이'],
  }
  const aliases: Record<string, string> = {
    측정항목: '지표 세로축',
    '고정 색상': '브랜드',
    '조회 설정': '추가 지표 소계 총계 펼침 단계 표시 개수',
    '목표선 표시': '목표값 기준선',
    '조건부 서식': '규칙',
    '고정 조건': '필터',
    '상세 분석 경로': '드릴다운 하위 단계',
  }
  const term = query.trim().replaceAll(' ', '').toLowerCase()
  const matches = Object.entries(groups)
    .flatMap(([tab, names]) => names.map((name) => ({ tab, name })))
    .filter(({ name }) =>
      (name + (aliases[name] || '')).replaceAll(' ', '').toLowerCase().includes(term),
    )
  function jump({ tab, name }: (typeof matches)[number]) {
    switchTab(tab)
    set('')
    requestAnimationFrame(() => {
      const nodes = [
        ...document.querySelectorAll<HTMLElement>(
          '.inspector :is(h4,label,button,.fieldSlot > b)',
        ),
      ]
      const label = (n: HTMLElement) =>
        n.getAttribute('aria-label') || n.textContent?.trim() || ''
      const el =
        nodes.find((n) => label(n) === name) || nodes.find((n) => label(n).startsWith(name))
      if (!el) return
      el.scrollIntoView({ block: 'center' })
      el.animate([{ outline: '2px solid #6986ff' }, { outline: '2px solid transparent' }], 1400)
      const input = el.querySelector<HTMLElement>('input,select,button') || el
      if (!input.hasAttribute('tabindex') && input.matches('h4,b')) input.tabIndex = -1
      input.focus({ preventScroll: true })
    })
  }
  return (
    <div className="settingsSearch">
      <input
        type="search"
        placeholder="설정 검색"
        aria-label="설정 검색"
        value={query}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') set('')
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && term && matches.length)
            jump(matches[0])
        }}
      />
      {term && (
        <div className="settingsResults">
          {matches.length ? (
            matches.map((m) => (
              <button key={m.name} onClick={() => jump(m)}>
                {m.name}
                <small>{m.tab}</small>
              </button>
            ))
          ) : (
            <p>일치하는 설정이 없습니다.</p>
          )}
        </div>
      )}
    </div>
  )
}
