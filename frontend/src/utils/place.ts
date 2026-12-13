import type { Box } from '../types'
export function place(b: Box) {
  return { left: b.x, top: b.y, width: b.width, height: b.height }
}
