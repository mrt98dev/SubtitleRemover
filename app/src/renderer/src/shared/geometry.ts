import type { Bbox } from '@shared/types'

export interface Size {
  width: number
  height: number
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
export const MIN_SIZE = 4

/** Kích thước lớn nhất của content (giữ tỉ lệ) vừa trong container. */
export function fitSize(container: Size, content: Size): Size {
  if (!content.width || !content.height || !container.width || !container.height) return { width: 0, height: 0 }
  const s = Math.min(container.width / content.width, container.height / content.height)
  return { width: Math.floor(content.width * s), height: Math.floor(content.height * s) }
}

/** Hai điểm (thứ tự bất kỳ) → bbox số nguyên. */
export function normalizeRect(x0: number, y0: number, x1: number, y1: number): Bbox {
  const x = Math.round(Math.min(x0, x1))
  const y = Math.round(Math.min(y0, y1))
  return [x, y, Math.round(Math.max(x0, x1)) - x, Math.round(Math.max(y0, y1)) - y]
}

/** Giữ bbox nằm trong khung W×H, kích thước tối thiểu MIN_SIZE. */
export function clampBbox([x, y, w, h]: Bbox, W: number, H: number): Bbox {
  w = Math.max(MIN_SIZE, Math.min(Math.round(w), W))
  h = Math.max(MIN_SIZE, Math.min(Math.round(h), H))
  x = Math.max(0, Math.min(Math.round(x), W - w))
  y = Math.max(0, Math.min(Math.round(y), H - h))
  return [x, y, w, h]
}

export function moveBbox([x, y, w, h]: Bbox, dx: number, dy: number, W: number, H: number): Bbox {
  return clampBbox([x + dx, y + dy, w, h], W, H)
}

export function resizeBbox([x, y, w, h]: Bbox, handle: Handle, dx: number, dy: number, W: number, H: number): Bbox {
  let x0 = x
  let y0 = y
  let x1 = x + w
  let y1 = y + h
  if (handle.includes('w')) x0 = Math.min(x0 + dx, x1 - MIN_SIZE)
  if (handle.includes('e')) x1 = Math.max(x1 + dx, x0 + MIN_SIZE)
  if (handle.includes('n')) y0 = Math.min(y0 + dy, y1 - MIN_SIZE)
  if (handle.includes('s')) y1 = Math.max(y1 + dy, y0 + MIN_SIZE)
  x0 = Math.max(0, x0)
  y0 = Math.max(0, y0)
  x1 = Math.min(W, x1)
  y1 = Math.min(H, y1)
  return normalizeRect(x0, y0, x1, y1)
}

/** Vị trí tay nắm theo tỉ lệ (0..1) trên bbox. */
export function handlePos(h: Handle): [number, number] {
  const fx = h.includes('w') ? 0 : h.includes('e') ? 1 : 0.5
  const fy = h.includes('n') ? 0 : h.includes('s') ? 1 : 0.5
  return [fx, fy]
}

/** Gợi ý vùng phụ đề: 1/4 dưới khung hình, chừa lề ngang 5%. */
export function suggestSubtitleBox(W: number, H: number): Bbox {
  return clampBbox([W * 0.05, H * 0.75, W * 0.9, H * 0.2], W, H)
}

/** Vùng logo mặc định: góc trên bên phải. */
export function defaultLogoBox(W: number, H: number): Bbox {
  return clampBbox([W * 0.76, H * 0.04, W * 0.2, H * 0.1], W, H)
}

/** Đổi toạ độ bbox giữa hai độ phân giải (áp Region sang video khác kích thước). */
export function scaleBbox([x, y, w, h]: Bbox, from: Size, to: Size): Bbox {
  const sx = to.width / from.width
  const sy = to.height / from.height
  return clampBbox([x * sx, y * sy, w * sx, h * sy], to.width, to.height)
}
