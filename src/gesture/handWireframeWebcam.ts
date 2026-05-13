import type { Lm } from './interpretHandGestures'

/** MediaPipe-style 21-landmark hand topology (segments for wireframe). */
export const HAND_WIREFRAME_EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [0, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [0, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [5, 9],
  [9, 13],
  [13, 17],
]

/**
 * Map normalized landmark (0–1, image space) to overlay pixel coords so they line up with
 * a mirrored (`scaleX(-1)`) video using `object-fit: cover`.
 */
export function handLmToOverlayPx(
  nx: number,
  ny: number,
  video: HTMLVideoElement,
): { x: number; y: number } {
  const vw = video.videoWidth
  const vh = video.videoHeight
  const cw = video.clientWidth
  const ch = video.clientHeight
  if (vw <= 0 || vh <= 0 || cw <= 0 || ch <= 0) return { x: 0, y: 0 }
  const scale = Math.max(cw / vw, ch / vh)
  const dispW = vw * scale
  const dispH = vh * scale
  const ox = (cw - dispW) / 2
  const oy = (ch - dispH) / 2
  let x = nx * vw * scale + ox
  let y = ny * vh * scale + oy
  x = cw - x
  return { x, y }
}

export function buildHandWireframePathD(lm: Lm[], video: HTMLVideoElement): string {
  const parts: string[] = []
  for (const [ia, ib] of HAND_WIREFRAME_EDGES) {
    const a = lm[ia]
    const b = lm[ib]
    if (!a || !b) continue
    const pa = handLmToOverlayPx(a.x, a.y, video)
    const pb = handLmToOverlayPx(b.x, b.y, video)
    parts.push(`M${pa.x.toFixed(2)},${pa.y.toFixed(2)}L${pb.x.toFixed(2)},${pb.y.toFixed(2)}`)
  }
  return parts.join('')
}
