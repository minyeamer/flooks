import MetricDetails, { type MetricContext } from './MetricDetails'
import type { ColumnStyle } from '../types'
import { createContext, useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../api'
import { csvBlob, withinLimit, type Sheet, type Cell } from '../utils/csv'
import { format, change } from '../utils/format'
import Modal from './Modal'
import './csv.css'

type Target = { details?: MetricContext; dashboard: string; chart: string; title: string }
export const ExportContext = createContext<Target | null>(null)
export function metricCell(
  value: Cell,
  formatted: boolean,
  kind?: string,
  decimals?: number | null,
  style?: ColumnStyle,
) {
  return formatted ? format(value, kind, decimals, style, '') : value
}
export function changeCell(
  now: number | null | undefined,
  prev: number | null | undefined,
  mode: string | undefined,
  formatted: boolean,
) {
  if (formatted) return change(now, prev, mode)
  return now == null || !prev ? null : mode === 'points' ? now - prev : (now - prev) / prev
}
export default function CsvExport({
  target,
  inline,
  inset,
  ...sheet
}: Sheet & { target?: Target; inline?: boolean; inset?: number }) {
  const context = useContext(ExportContext)
  const source = target ?? context
  const [open, set] = useState(false)
  const [details, inspect] = useState(false)
  if (!source || !sheet.count) return null
  const label = source.details ? '지표 설명 및 CSV 다운로드' : 'CSV 다운로드'
  return (
    <>
      <button
        type="button"
        className={inline ? 'csvInline' : 'csvMore'}
        style={inset ? { right: inset + 3 } : undefined}
        title={label}
        aria-label={(source.title || source.chart) + ' ' + label}
        aria-haspopup="dialog"
        onClick={() => (source.details ? inspect(true) : set(true))}
      >
        {inline ? (source.details ? '지표 · CSV' : 'CSV ↓') : '•••'}
      </button>
      {details && source.details && (
        <MetricDetails
          context={source.details}
          close={() => inspect(false)}
          download={() => {
            inspect(false)
            set(true)
          }}
        />
      )}
      {open &&
        createPortal(
          <Options sheet={sheet} source={source} close={() => set(false)} />,
          document.body,
        )}
    </>
  )
}
function Options({
  sheet,
  source,
  close,
}: {
  sheet: Sheet
  source: Target
  close: () => void
}) {
  const [excel, setExcel] = useState(true),
    [formatted, setFormat] = useState(false),
    [total, setTotal] = useState(false),
    [page, setPage] = useState(false)
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(false)
  const { dashboard, chart, title } = source
  const start = page && sheet.page ? sheet.page.start : 0
  const count =
    page && sheet.page
      ? Math.max(0, Math.min(sheet.page.size, sheet.count - start))
      : sheet.count
  const rows = count + Number(total),
    columns = sheet.headers.length
  const valid = count > 0 && withinLimit(rows, columns)
  async function save() {
    setBusy(true)
    fail(false)
    try {
      const res = await api<{ allowed: boolean }>('exports', {
        dashboard,
        chart,
        rows,
        columns,
        format: excel ? 'excel' : 'csv',
      })
      if (res.allowed !== true) throw Error('Export denied')
      const url = URL.createObjectURL(csvBlob(sheet, start, count, formatted, total, excel))
      const link = document.createElement('a')
      link.href = url
      link.download =
        (title || chart).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 75) + '.csv'
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      link.click()
      close()
    } catch {
      fail(true)
      setBusy(false)
    }
  }
  return (
    <Modal
      className="explore csvOptions"
      aria-label="CSV 다운로드"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <h2>CSV 다운로드</h2>
      <p>
        {title || chart} · {rows.toLocaleString('ko-KR')}행 × {columns}열
      </p>
      <fieldset disabled={busy}>
        <label>
          파일 형식
          <select
            value={excel ? 'excel' : 'csv'}
            onChange={(e) => setExcel(e.target.value === 'excel')}
          >
            <option value="excel">Excel용 CSV (UTF-8 BOM)</option>
            <option value="csv">CSV (UTF-8)</option>
          </select>
        </label>
        {sheet.page && (
          <label>
            내보낼 범위
            <select
              value={page ? 'page' : 'all'}
              onChange={(e) => setPage(e.target.value === 'page')}
            >
              <option value="all">전체 집계 결과</option>
              <option value="page">현재 페이지</option>
            </select>
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={formatted}
            onChange={(e) => setFormat(e.target.checked)}
          />
          표시 형식 유지
        </label>
        {sheet.total && (
          <label>
            <input
              type="checkbox"
              checked={total}
              onChange={(e) => setTotal(e.target.checked)}
            />
            전체 합계 포함
          </label>
        )}
      </fieldset>
      {sheet.note && <p>{sheet.note}</p>}
      <p>최대 25만 행 · 16,384열 · 200만 셀</p>
      {!valid && <p role="alert">선택한 범위를 다운로드할 수 없습니다. 범위를 줄여 주세요.</p>}
      {error && (
        <p role="alert">다운로드할 수 없습니다. 로그인 상태와 다운로드 권한을 확인해 주세요.</p>
      )}
      <div>
        <button disabled={busy} onClick={close}>
          취소
        </button>{' '}
        <button className="primary" disabled={busy || !valid} onClick={save}>
          {busy ? '준비 중…' : '다운로드'}
        </button>
      </div>
    </Modal>
  )
}
