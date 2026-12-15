// 카드는 같은 데이터셋의 집계를 공유할 수 있게 한 요청으로 유지한다.
export function batches(ids: string[], cards: Set<string>, visible: Set<string>) {
  const scores = ids.filter((id) => cards.has(id))
  const rest = ids.filter((id) => !cards.has(id))
  function pairs(onScreen: boolean) {
    const list = rest.filter((id) => visible.has(id) === onScreen)
    const groups: string[][] = []
    for (let i = 0; i < list.length; i += 2) groups.push(list.slice(i, i + 2))
    return groups
  }
  const first = pairs(true)
  const later = pairs(false)
  if (scores.length) (scores.some((id) => visible.has(id)) ? first : later).unshift(scores)
  return [...first, ...later]
}

export async function loadBatches(
  groups: string[][],
  signal: AbortSignal,
  load: (ids: string[]) => Promise<void>,
) {
  let index = 0
  async function worker() {
    while (!signal.aborted && index < groups.length) await load(groups[index++])
  }
  await Promise.all([worker(), worker()])
}
