export function shift(day: string, n: number) {
  const t = Date.parse(day)
  return new Date(t + n * 86400000).toISOString().slice(0, 10)
}
export function yesterday(zone: string, now = new Date()) {
  return shift(now.toLocaleDateString('sv-SE', { timeZone: zone }), -1)
}

export function initialRange(params: URLSearchParams, zone: string, now = new Date()) {
  const day = yesterday(zone, now)
  return { start: params.get('start') || day, end: params.get('end') || day }
}

export const comparisons = {
  previous: '직전 기간',
  week: '전주',
  month: '전월',
  year: '전년',
  custom: '직접 지정',
}

export type Comparison = { mode: keyof typeof comparisons; custom?: string }

function validDay(day: string) {
  return (
    /^[0-9]{4}-\d\d-\d\d$/.test(day) &&
    day >= '0001-01-01' &&
    Number.isFinite(Date.parse(day)) &&
    shift(day, 0) === day
  )
}

export function compareRange(
  { start, end }: { start: string; end: string },
  choice: Comparison,
) {
  if (!validDay(start) || !validDay(end)) return
  const span = (Date.parse(end) - Date.parse(start)) / 86400000
  if (span < 0 || span >= 90) return
  let from: string
  const { mode, custom } = choice
  if (mode === 'custom') {
    if (!custom || !validDay(custom) || custom >= start) return
    from = custom
  } else if (mode === 'week' || mode === 'previous') {
    from = shift(start, mode === 'week' ? -7 : -span - 1)
  } else {
    // 월말과 윤일은 대상 월의 마지막 날짜로 제한한다.
    const t = new Date(start)
    const day = t.getUTCDate()
    t.setUTCMonth(t.getUTCMonth() - (mode === 'month' ? 1 : 12), 1)
    const first = t.toISOString().slice(0, 10)
    t.setUTCMonth(t.getUTCMonth() + 1, 0)
    from = shift(first, Math.min(day, t.getUTCDate()) - 1)
  }
  if (!validDay(from)) return
  return { start: from, end: shift(from, span) }
}

export function initialComparison(
  p: URLSearchParams,
  range: { start: string; end: string },
): Comparison {
  const mode = p.get('_compare')
  if (mode && Object.hasOwn(comparisons, mode)) {
    const choice = { mode: mode as Comparison['mode'], custom: p.get('_from') || undefined }
    if (compareRange(range, choice)) return choice
  }
  return { mode: 'previous' }
}
