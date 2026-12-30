export type Cell = string | number | null | undefined
export type Sheet = {
  headers: string[]
  formattedHeaders?: string[]
  count: number
  row: (i: number, formatted: boolean) => Cell[]
  totalFirst?: boolean
  total?: (formatted: boolean) => Cell[]
  page?: { start: number; size: number }
  note?: string
}
export function withinLimit(rows: number, columns: number) {
  return (
    rows > 0 && rows <= 250000 && columns > 0 && columns <= 16384 && rows * columns <= 2000000
  )
}
function quote(value: Cell) {
  let s = String(value ?? '')
  // 숫자와 표시용 부호는 유지하고, 수식으로 실행될 수 있는 문자열은 텍스트로 처리한다.
  if (
    typeof value === 'string' &&
    /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/u.test(s) &&
    !/^[+-]\d+(?:,\d{3})*(?:\.\d+)?(?:%p?|원|천|만|억|조)?$/.test(s)
  )
    s = "'" + s
  return '"' + s.replaceAll('"', '""') + '"'
}
export function csvBlob(
  sheet: Sheet,
  start: number,
  count: number,
  formatted: boolean,
  total: boolean,
  excel: boolean,
) {
  if (
    start < 0 ||
    start + count > sheet.count ||
    !withinLimit(count + Number(total), sheet.headers.length)
  )
    throw Error('Invalid CSV range')
  const chunks: string[] = []
  let part = excel ? '\ufeff' : ''
  function append(cells: Cell[]) {
    if (cells.length !== sheet.headers.length) throw Error('Invalid CSV row')
    part += cells.map(quote).join(',') + '\r\n'
    if (part.length >= 65536) {
      chunks.push(part)
      part = ''
    }
  }
  append(formatted && sheet.formattedHeaders ? sheet.formattedHeaders : sheet.headers)
  if (total && sheet.totalFirst && sheet.total) append(sheet.total(formatted))
  for (let i = start; i < start + count; i++) append(sheet.row(i, formatted))
  if (total && !sheet.totalFirst && sheet.total) append(sheet.total(formatted))
  chunks.push(part)
  return new Blob(chunks, { type: 'text/csv;charset=utf-8' })
}
