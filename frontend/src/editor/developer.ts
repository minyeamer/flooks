import type { Draft, Item } from './model'

export function element(item: Item, draft: Draft) {
  return { box: item.box, ...(item.box.chart ? { chart: draft.charts[item.box.chart] } : {}) }
}

export function update(text: string, item: Item, draft: Draft): Draft {
  const value = JSON.parse(text)
  const id = item.box.chart
  if (
    !value?.box ||
    Array.isArray(value.box) ||
    typeof value.box !== 'object' ||
    Object.keys(value).some((k) => k !== 'box' && !(id && k === 'chart'))
  )
    throw Error('Expected box and, for panels, chart.')
  if (value.box.chart !== id || value.box.id !== item.box.id || (id && value.chart?.id !== id))
    throw Error('Element identifiers cannot change.')
  return {
    ...draft,
    items: draft.items.map((i) => (i.key === item.key ? { ...i, box: value.box } : i)),
    charts: id ? { ...draft.charts, [id]: value.chart } : draft.charts,
  }
}

export function changes(a: unknown, b: unknown, path = ''): string[] {
  if (a === b) return []
  if (
    a &&
    b &&
    typeof a === 'object' &&
    typeof b === 'object' &&
    Array.isArray(a) === Array.isArray(b)
  ) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) =>
      changes(Reflect.get(a, k), Reflect.get(b, k), path + '/' + k),
    )
  }
  return [path + '\n− ' + (JSON.stringify(a) ?? '∅') + '\n+ ' + (JSON.stringify(b) ?? '∅')]
}

type Schema = { properties?: Record<string, Schema>; items?: Schema; enum?: string[] }
export function suggestions(
  schemas: Record<string, Schema>,
  kind: Item['kind'],
  datasets: Record<string, { metrics: object; dimensions: object }>,
) {
  const words = new Set<string>()
  function visit(node?: Schema) {
    for (const [key, v] of Object.entries(node?.properties ?? {})) {
      words.add(key)
      visit(v)
    }
    if (node?.items) visit(node.items)
    for (const v of node?.enum ?? []) if (typeof v === 'string') words.add(v)
  }
  visit(schemas.dashboard?.properties?.[kind])
  if (kind === 'panels') visit(schemas.chart)
  if (kind === 'filters' || kind === 'panels')
    for (const [id, d] of Object.entries(datasets)) {
      for (const k of [id, ...Object.keys(d.metrics ?? {}), ...Object.keys(d.dimensions ?? {})])
        words.add(k)
    }
  return [...words]
}

export const languages = ['cURL', 'Python', 'JS', 'JSON']
export function snippet(origin: string, path: string, body: unknown, lang: string) {
  const url = origin + '/api/v1/' + path
  const json = JSON.stringify(
    body,
    (key, v) => {
      if (
        [
          'default',
          'value',
          'values',
          'batch',
          'text',
          'title',
          'label',
          'placeholder',
          'description',
          'revision',
          'token',
          'sql',
          'sqltext',
          'password',
          'secret',
          'authorization',
        ].includes(key.toLowerCase())
      )
        return Array.isArray(v) ? v.map(() => '<hidden>') : '<hidden>'
      return v
    },
    2,
  )
  const data = JSON.stringify(json)
  if (lang === 'cURL')
    return (
      "curl --fail-with-body '" +
      url +
      "' -H 'Origin: " +
      origin +
      "' -H 'Content-Type: application/json' --data-binary '" +
      json.replaceAll("'", "'\\''") +
      "'"
    )
  if (lang === 'Python')
    return `from urllib.request import Request, urlopen
req = Request("${url}", data=${data}.encode(), headers={"Content-Type": "application/json", "Origin": "${origin}"})
with urlopen(req) as response:
    print(response.status)`
  if (lang === 'JS')
    return `const response = await fetch("${url}", {
  method: "POST",
  headers: {"Content-Type": "application/json", "Origin": "${origin}"},
  body: ${data}
})
if (!response.ok) throw Error(response.statusText)
console.log(response.status)`
  return json
}
