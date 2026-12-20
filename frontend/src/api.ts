export async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch('/api/v1/' + path, {
    signal,
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  })
  const data = await r.json()
  if (!r.ok) throw Error(data.error || r.statusText)
  if (
    body &&
    (/^auth\/(verify|logout|users)$/.test(path) || path.startsWith('sharing/')) &&
    typeof BroadcastChannel !== 'undefined'
  ) {
    const channel = new BroadcastChannel('flooks-session')
    channel.postMessage('invalidate')
    channel.close()
  }
  return data
}
