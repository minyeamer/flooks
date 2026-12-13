import type { Box } from '../types'
export function place(b: Box) {
  return { zIndex: b.z, left: b.x, top: b.y, width: b.width, height: b.height }
}
