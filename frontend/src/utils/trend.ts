export type Point = { day: string; value: number | null; is_current: boolean }

// 겹치는 날짜도 기간별로 구분하고, 관측값이 없는 날은 비워 둔다.
export function alignDays(days: string[], previous: string[], rows: Point[]) {
  const currentValues = new Map<string, number | null>()
  const previousValues = new Map<string, number | null>()
  for (const row of rows) {
    const values = row.is_current ? currentValues : previousValues
    values.set(row.day, row.value)
  }
  return days.map((day, i) => ({
    day,
    value: currentValues.get(day) ?? null,
    priorDay: previous[i],
    prior: previousValues.get(previous[i]) ?? null,
  }))
}
