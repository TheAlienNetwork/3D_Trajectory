import type { Lm } from './interpretHandGestures'

function dist2(a: Lm, b: Lm) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Index extended, middle more curled — “pointing” at the screen. */
export function isIndexPointingPose(lm: Lm[]): boolean {
  if (lm.length < 21) return false
  const w = lm[0]!
  const idxExt = dist2(lm[8]!, w) > dist2(lm[6]!, w) * 1.03
  const midCurled = dist2(lm[12]!, w) < dist2(lm[10]!, w) * 1.17
  return idxExt && midCurled
}

/** Map index fingertip (normalized image) to viewport client coords; mirror matches CSS preview. */
export function indexTipToViewportClient(lm: Lm[], mirrorVideoX: boolean): { clientX: number; clientY: number } {
  const tip = lm[8]!
  const nx = mirrorVideoX ? 1 - tip.x : tip.x
  const ny = tip.y
  const pad = 0.02
  const cx = Math.min(1 - pad, Math.max(pad, nx)) * window.innerWidth
  const cy = Math.min(1 - pad, Math.max(pad, ny)) * window.innerHeight
  return { clientX: cx, clientY: cy }
}

/**
 * Two quick pinch–release cycles (thumb–index) within a window (e.g. dismiss via Escape).
 * Uses the same distance thresholds as `HandGestureInterpreter` pinch.
 */
export class WebcamDoublePinchClick {
  private prevPinched = false
  private pinchDownAt = 0
  private tapCount = 0
  private firstTapAt = 0

  reset() {
    this.prevPinched = false
    this.pinchDownAt = 0
    this.tapCount = 0
    this.firstTapAt = 0
  }

  /**
   * @param pinchDist normalized thumb–index distance
   * @returns true once when a double quick pinch is recognized
   */
  feed(pinchDist: number, nowMs: number): boolean {
    const closed = pinchDist < 0.048
    const open = pinchDist > 0.112

    let fired = false
    if (this.prevPinched && open) {
      const held = nowMs - this.pinchDownAt
      if (held < 300) {
        if (this.tapCount === 0 || nowMs - this.firstTapAt > 850) {
          this.tapCount = 0
          this.firstTapAt = nowMs
        }
        this.tapCount++
        if (this.tapCount === 2) {
          fired = true
          this.tapCount = 0
        }
      } else {
        this.tapCount = 0
      }
    }
    if (!this.prevPinched && closed) {
      this.pinchDownAt = nowMs
    }
    this.prevPinched = closed
    return fired
  }
}

/** Move synthetic pointer to viewport coords (bubbles on element under the point). */
export function dispatchSyntheticPointerMove(clientX: number, clientY: number): void {
  const target = document.elementFromPoint(clientX, clientY)
  if (!target) return
  const common = {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    view: window,
  } as const
  try {
    target.dispatchEvent(
      new PointerEvent('pointermove', {
        ...common,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        buttons: 0,
      }),
    )
  } catch {
    /* PointerEvent unsupported */
  }
  target.dispatchEvent(new MouseEvent('mousemove', { ...common }))
}

/** Dispatch Escape for closing dialogs / modals (many UIs listen on document/window). */
export function dispatchEscapeKey(): void {
  const opts = { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true } as const
  try {
    window.dispatchEvent(new KeyboardEvent('keydown', opts))
    window.dispatchEvent(new KeyboardEvent('keyup', opts))
  } catch {
    document.dispatchEvent(new KeyboardEvent('keydown', opts))
    document.dispatchEvent(new KeyboardEvent('keyup', opts))
  }
}

export function dispatchViewportSyntheticClick(clientX: number, clientY: number): void {
  const target = document.elementFromPoint(clientX, clientY)
  if (!target) return

  const common = {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button: 0,
    buttons: 1,
    view: window,
  } as const

  try {
    target.dispatchEvent(
      new PointerEvent('pointerdown', {
        ...common,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
      }),
    )
    target.dispatchEvent(new MouseEvent('mousedown', { ...common }))
    target.dispatchEvent(
      new PointerEvent('pointerup', {
        ...common,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
      }),
    )
    target.dispatchEvent(new MouseEvent('mouseup', { ...common }))
    target.dispatchEvent(new MouseEvent('click', { ...common }))
  } catch {
    target.dispatchEvent(new MouseEvent('mousedown', { ...common }))
    target.dispatchEvent(new MouseEvent('mouseup', { ...common }))
    target.dispatchEvent(new MouseEvent('click', { ...common }))
  }
}
