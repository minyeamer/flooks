import type { MobilePanel } from '../types'

export function narrowScreen(width: number, touch: boolean) {
  return width <= 768 || (touch && width <= 1024)
}

type Box = { x: number; y: number; mobile?: MobilePanel }

export function mobileRows<T extends Box>(boxes: T[], type: (box: T) => string) {
  return boxes
    .map((box, index) => {
      const kind = type(box)
      const card = kind === 'scorecard'
      const table = kind === 'table' || kind === 'pivot'
      const height = box.mobile?.height || (card ? 104 : table ? 420 : 288)
      return { box, index, card, height, hidden: !!box.mobile?.hidden }
    })
    .sort(
      (a, b) =>
        (a.box.mobile?.order || Infinity) - (b.box.mobile?.order || Infinity) ||
        Number(b.card) - Number(a.card) ||
        (a.box.y ?? 0) - (b.box.y ?? 0) ||
        (a.box.x ?? 0) - (b.box.x ?? 0),
    )
}

export function reportLayout(width: number, touch: boolean, mode: string, canvas: number) {
  const mobile = mode === 'mobile' || (mode !== 'desktop' && narrowScreen(width, touch))
  return {
    mobile,
    compact: mobile || width <= 1240,
    scale: Math.min(1, Math.max(1, width - 36) / canvas),
  }
}
