import type { ReportBinding } from '../home/library'
import type { Selection } from '../types'
import { dashboardLink, filterParam } from './analysis.ts'

export function linkedParams(
  bindings: ReportBinding[],
  from: string,
  to: string,
  sel: Selection,
) {
  const p = new URLSearchParams()
  for (const { targets } of bindings) {
    const src = targets[from],
      dest = targets[to]
    if (!Object.hasOwn(targets, from) || !Object.hasOwn(targets, to)) continue
    if (src === 'period') {
      p.set('start', sel.dateRange.start)
      p.set('end', sel.dateRange.end)
    } else {
      const values = sel.filters[src.slice(7)] || []
      // An explicit empty value clears the target's default selection.
      for (const v of values.length ? values : ['']) p.append(filterParam(dest.slice(7)), v)
    }
  }
  return p
}
export function linkedHref(report: string, to: string, params: URLSearchParams) {
  return dashboardLink(to, undefined, report) + (params.size ? '&' + params : '')
}
