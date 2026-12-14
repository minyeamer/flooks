export type Column = { name: string; type: string; repeated?: boolean }
export type FieldRow = { id: string; label: string; type: string; expression?: string; format?: string }
export type Source = {
  id: string
  name: string
  sql?: string
  dateField: string
  parameters?: Record<string, number>
  dimensions: Record<string, { label: string; type: string }>
  metrics: Record<string, { label: string; expression: string; format?: string }>
}

export function fromSource(d: Source): FieldRow[] {
  return [
    ...Object.entries(d.dimensions).map(([id, v]) => ({ id, ...v })),
    ...Object.entries(d.metrics || {}).map(([id, v]) => ({ id, ...v, type: 'metric' })),
  ]
}
export function importFields(fields: FieldRow[], schema: Column[]) {
  const types: Record<string, string> = {
    INTEGER: 'number',
    FLOAT: 'number',
    NUMERIC: 'number',
    BIGNUMERIC: 'number',
    BOOLEAN: 'boolean',
    STRING: 'string',
    DATE: 'date',
    TIME: 'time',
    DATETIME: 'datetime',
    TIMESTAMP: 'timestamp',
  }
  const added = schema
    .filter((c) => types[c.type] && !c.repeated && !fields.some((f) => f.id === c.name))
    .map((c) => ({ id: c.name, label: c.name, type: types[c.type] }))
  return [...fields, ...added]
}
export function serialize(fields: FieldRow[], params: string[][]) {
  const dimensions: Source['dimensions'] = {},
    metrics: Source['metrics'] = {}
  const keys = new Set<string>()
  function check(k: string) {
    if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(k) || keys.has(k.toLowerCase()) || k === '__proto__')
      throw Error('Invalid or duplicate ID: ' + k)
    keys.add(k.toLowerCase())
  }
  const parameters: Record<string, number> = {}
  for (const [k, v] of params) {
    check(k)
    if (!/^-?\d+$/.test(v) || !Number.isSafeInteger(Number(v))) throw Error('Invalid integer: ' + k)
    parameters[k] = Number(v)
  }
  keys.clear()
  for (const { id, label, type, expression, format } of fields) {
    check(id)
    if (!label.trim()) throw Error('Missing label: ' + id)
    if (type === 'metric') {
      if (!expression?.trim()) throw Error('Missing expression: ' + id)
      metrics[id] = { label, expression, format }
    } else dimensions[id] = { label, type }
  }
  return { dimensions, metrics, parameters: params.length ? parameters : undefined }
}
