/** Normalized landmark (0–1 video space, y down). */
export type Lm = { x: number; y: number; z?: number }

type CooldownKey = 'station_nav' | 'pinch_close_inspect' | 'pinch_release_zoom_station'

const COOLDOWN_NAV_MS = 420
const COOLDOWN_CLOSE_MS = 420
const COOLDOWN_PINCH_MS = 720
const SWIPE_WINDOW = 12

const PINCH_MAX_WRIST_SPEED = 1.22
const PINCH_MIN_HOLD_MS = 205
const PINCH_MIN_HOLD_SLOW_WRIST_MS = 400

function wristRegressionV(ring: { x: number; y: number; t: number }[]): { vx: number; vy: number } {
  const n = ring.length
  if (n < 5) return { vx: 0, vy: 0 }
  const t0 = ring[0]!.t
  if (ring[n - 1]!.t - t0 < 14) return { vx: 0, vy: 0 }
  let meanT = 0,
    meanX = 0,
    meanY = 0
  for (const p of ring) {
    const tn = p.t - t0
    meanT += tn
    meanX += p.x
    meanY += p.y
  }
  meanT /= n
  meanX /= n
  meanY /= n
  let stt = 0,
    stx = 0,
    sty = 0
  for (const p of ring) {
    const dt = p.t - t0 - meanT
    const dx = p.x - meanX
    const dy = p.y - meanY
    stt += dt * dt
    stx += dt * dx
    sty += dt * dy
  }
  if (stt < 1e-10) return { vx: 0, vy: 0 }
  return { vx: (stx / stt) * 1000, vy: (sty / stt) * 1000 }
}

function dist2(a: Lm, b: Lm) {
  const dx = a.x - b.x
  const dy = a.y - b.y
  return Math.hypot(dx, dy)
}

function fingerExtended(lm: Lm[], tip: number, pip: number, wrist: number): boolean {
  const dTip = dist2(lm[tip]!, lm[wrist]!)
  const dPip = dist2(lm[pip]!, lm[wrist]!)
  return dTip > dPip * 1.11
}

function closedFistLm(lm: Lm[]): boolean {
  return (
    !fingerExtended(lm, 8, 6, 0) &&
    !fingerExtended(lm, 12, 10, 0) &&
    !fingerExtended(lm, 16, 14, 0) &&
    !fingerExtended(lm, 20, 18, 0)
  )
}

function isPinchOpenDist(d: number): boolean {
  return d > 0.112
}

/** Open palm: fingers extended and thumb–index not pinched closed. */
function openPalmLm(lm: Lm[]): boolean {
  if (lm.length < 21) return false
  const pinchD = dist2(lm[4]!, lm[8]!)
  if (!isPinchOpenDist(pinchD)) return false
  return (
    fingerExtended(lm, 8, 6, 0) &&
    fingerExtended(lm, 12, 10, 0) &&
    fingerExtended(lm, 16, 14, 0) &&
    fingerExtended(lm, 20, 18, 0)
  )
}

/** Wrist→middle-tip elevation in image (y down) for tilt / pitch. */
function tiltPitchRawFromLm(lm: Lm[], flipX: number): number {
  const wrist = lm[0]!
  const midTip = lm[12]!
  const dx = flipX * (midTip.x - wrist.x)
  const dy = wrist.y - midTip.y
  return Math.atan2(dy, Math.hypot(dx, 0.06))
}

export type HandPilotEvent =
  | { kind: 'station_step_next' }
  | { kind: 'station_step_prev' }
  | { kind: 'pinch_close_inspect' }
  | { kind: 'pinch_release_zoom_station' }
  | { kind: 'orbit_delta'; deltaRad: number }
  | { kind: 'orbit_pitch_delta'; deltaRad: number }

type HandPoseMem = { prevOpen: boolean; prevFist: boolean }

export class HandGestureInterpreter {
  private wristRing: { x: number; y: number; t: number }[] = []
  private pinchWasClosed = false
  private pinchCloseEnteredAt: number | null = null
  private lastEvents: Partial<Record<CooldownKey, number>> = {}
  private palmAngleEma: number | null = null
  private prevPalmAngleEma: number | null = null
  private palmPitchEma: number | null = null
  private prevPalmPitchEma: number | null = null
  private lastOrbitEmitMs = 0
  private lastPitchEmitMs = 0
  private suppressPinchUntilMs = 0
  private readonly handMem: [HandPoseMem, HandPoseMem] = [
    { prevOpen: false, prevFist: false },
    { prevOpen: false, prevFist: false },
  ]

  reset() {
    this.wristRing = []
    this.pinchWasClosed = false
    this.pinchCloseEnteredAt = null
    this.palmAngleEma = null
    this.prevPalmAngleEma = null
    this.palmPitchEma = null
    this.prevPalmPitchEma = null
    this.lastOrbitEmitMs = 0
    this.lastPitchEmitMs = 0
    this.lastEvents = {}
    this.suppressPinchUntilMs = 0
    this.handMem[0] = { prevOpen: false, prevFist: false }
    this.handMem[1] = { prevOpen: false, prevFist: false }
  }

  private cooldownMs(kind: CooldownKey): number {
    if (kind === 'station_nav') return COOLDOWN_NAV_MS
    if (kind === 'pinch_close_inspect') return COOLDOWN_CLOSE_MS
    return COOLDOWN_PINCH_MS
  }

  private canEmit(kind: CooldownKey, now: number): boolean {
    return now - (this.lastEvents[kind] ?? 0) > this.cooldownMs(kind)
  }

  private mark(kind: CooldownKey, now: number) {
    this.lastEvents[kind] = now
  }

  private isPinchClosedDist(d: number): boolean {
    return d < 0.048
  }

  private isPinchOpenDist(d: number): boolean {
    return d > 0.112
  }

  /** @deprecated use interpretHands */
  interpret(lm: Lm[] | undefined, nowMs: number, opts?: { mirrorVideoX?: boolean }): HandPilotEvent[] {
    if (!lm || lm.length < 21) return this.interpretHands([], nowMs, opts)
    return this.interpretHands([lm], nowMs, opts)
  }

  /**
   * Up to two hands (MediaPipe order). Hand 0 drives pinch-zoom-in wrist guard + single-hand palm-roll yaw;
   * **two-hand pitch**: one hand holds an open palm (anchor), the other tilts (wrist↔middle finger) for look up/down.
   * Both hands can trigger station steps and open→pinch close.
   */
  interpretHands(hands: Lm[][] | undefined, nowMs: number, opts?: { mirrorVideoX?: boolean }): HandPilotEvent[] {
    const out: HandPilotEvent[] = []
    const flipX = opts?.mirrorVideoX ? -1 : 1
    const list = hands?.filter((h) => h && h.length >= 21) ?? []
    if (list.length === 0) {
      this.wristRing = []
      this.palmAngleEma = null
      this.prevPalmAngleEma = null
      this.palmPitchEma = null
      this.prevPalmPitchEma = null
      return out
    }

    const primary = list[0]!

    const wrist = primary[0]!
    const thumbTip = primary[4]!
    const indexTip = primary[8]!
    const middleTip = primary[12]!
    const middleMcp = primary[9]!

    const pinchDist0 = dist2(thumbTip, indexTip)
    const pinchClosed = this.isPinchClosedDist(pinchDist0)
    const pinchOpen = this.isPinchOpenDist(pinchDist0)

    this.wristRing.push({ x: wrist.x, y: wrist.y, t: nowMs })
    while (this.wristRing.length > SWIPE_WINDOW) this.wristRing.shift()

    let pinchHeldMs = 0
    let pinchReleaseEdge = false
    if (pinchClosed) {
      if (!this.pinchWasClosed) this.pinchCloseEnteredAt = nowMs
      this.pinchWasClosed = true
    } else if (this.pinchWasClosed && pinchOpen) {
      pinchHeldMs = this.pinchCloseEnteredAt != null ? nowMs - this.pinchCloseEnteredAt : 0
      pinchReleaseEdge = true
      this.pinchWasClosed = false
      this.pinchCloseEnteredAt = null
    } else if (pinchOpen) {
      this.pinchWasClosed = false
      this.pinchCloseEnteredAt = null
    }

    let wristSpeed = 0
    if (this.wristRing.length >= 7) {
      const first = this.wristRing[0]!
      const last = this.wristRing[this.wristRing.length - 1]!
      const dt = Math.max(10, last.t - first.t)
      const epVx = ((last.x - first.x) / dt) * 1000
      const epVy = ((last.y - first.y) / dt) * 1000
      const reg = wristRegressionV(this.wristRing)
      const rvx = Math.abs(epVx) > Math.abs(reg.vx) * 0.75 ? epVx : reg.vx
      const rvy = Math.abs(epVy) > Math.abs(reg.vy) * 0.75 ? epVy : reg.vy
      wristSpeed = Math.hypot(rvx, rvy)
    }

    let consumed = false

    for (let hi = 0; hi < Math.min(2, list.length); hi++) {
      const lm = list[hi]!
      const mem = this.handMem[hi]!
      const pinchD = dist2(lm[4]!, lm[8]!)
      const pClosed = this.isPinchClosedDist(pinchD)
      const pOpen = this.isPinchOpenDist(pinchD)

      const extIdx = fingerExtended(lm, 8, 6, 0)
      const extMid = fingerExtended(lm, 12, 10, 0)
      const extRing = fingerExtended(lm, 16, 14, 0)
      const extPinky = fingerExtended(lm, 20, 18, 0)
      const openPalm = extIdx && extMid && extRing && extPinky && pOpen
      const fist = closedFistLm(lm)

      if (mem.prevOpen && fist && !pClosed && this.canEmit('station_nav', nowMs)) {
        out.push({ kind: 'station_step_next' })
        this.mark('station_nav', nowMs)
        consumed = true
      } else if (mem.prevFist && openPalm && this.canEmit('station_nav', nowMs)) {
        out.push({ kind: 'station_step_prev' })
        this.mark('station_nav', nowMs)
        consumed = true
      } else if (mem.prevOpen && pClosed && !fist && this.canEmit('pinch_close_inspect', nowMs)) {
        out.push({ kind: 'pinch_close_inspect' })
        this.mark('pinch_close_inspect', nowMs)
        consumed = true
      }

      mem.prevOpen = openPalm
      mem.prevFist = fist
    }

    if (consumed) {
      this.wristRing = []
      this.pinchWasClosed = false
      this.pinchCloseEnteredAt = null
      this.suppressPinchUntilMs = nowMs + 480
    }

    const pinchAllowedByMotion =
      pinchReleaseEdge &&
      nowMs >= this.suppressPinchUntilMs &&
      (wristSpeed < PINCH_MAX_WRIST_SPEED || pinchHeldMs >= PINCH_MIN_HOLD_SLOW_WRIST_MS) &&
      pinchHeldMs >= PINCH_MIN_HOLD_MS &&
      this.canEmit('pinch_release_zoom_station', nowMs)

    if (pinchAllowedByMotion && !consumed) {
      out.push({ kind: 'pinch_release_zoom_station' })
      this.mark('pinch_release_zoom_station', nowMs)
    }

    const extIdx = fingerExtended(primary, 8, 6, 0)
    const extMid = fingerExtended(primary, 12, 10, 0)
    const extRing = fingerExtended(primary, 16, 14, 0)
    const extPinky = fingerExtended(primary, 20, 18, 0)
    const openPalm0 = extIdx && extMid && extRing && extPinky && pinchOpen

    if (openPalm0) {
      const raw = Math.atan2(middleTip.y - middleMcp.y, flipX * (middleTip.x - middleMcp.x))
      this.palmAngleEma =
        this.palmAngleEma == null ? raw : this.palmAngleEma * 0.34 + raw * 0.66

      if (this.prevPalmAngleEma != null && nowMs - this.lastOrbitEmitMs >= 6) {
        let d = this.palmAngleEma - this.prevPalmAngleEma
        while (d > Math.PI) d -= Math.PI * 2
        while (d < -Math.PI) d += Math.PI * 2
        const cap = 0.32
        const dUse = Math.max(-cap, Math.min(cap, d))
        if (Math.abs(dUse) > 0.00125) {
          out.push({ kind: 'orbit_delta', deltaRad: dUse * -3.65 })
          this.lastOrbitEmitMs = nowMs
        }
      }
      this.prevPalmAngleEma = this.palmAngleEma
    } else {
      this.palmAngleEma = null
      this.prevPalmAngleEma = null
    }

    /** Two-hand pitch: anchor = one open palm; other hand tilts (fingers up/down in frame). */
    if (list.length >= 2) {
      const h0 = list[0]!
      const h1 = list[1]!
      const op0 = openPalmLm(h0)
      const op1 = openPalmLm(h1)
      let tiltLm: Lm[] | undefined
      if (op0 && !op1) tiltLm = h1
      else if (op1 && !op0) tiltLm = h0
      else if (op0 && op1) tiltLm = h1

      if (tiltLm) {
        const pitchRaw = tiltPitchRawFromLm(tiltLm, flipX)
        this.palmPitchEma =
          this.palmPitchEma == null ? pitchRaw : this.palmPitchEma * 0.34 + pitchRaw * 0.66
        if (this.prevPalmPitchEma != null && nowMs - this.lastPitchEmitMs >= 6) {
          let dp = this.palmPitchEma - this.prevPalmPitchEma
          while (dp > Math.PI) dp -= Math.PI * 2
          while (dp < -Math.PI) dp += Math.PI * 2
          const pcap = 0.26
          const dpUse = Math.max(-pcap, Math.min(pcap, dp))
          if (Math.abs(dpUse) > 0.0012) {
            out.push({ kind: 'orbit_pitch_delta', deltaRad: dpUse * -3.35 })
            this.lastPitchEmitMs = nowMs
          }
        }
        this.prevPalmPitchEma = this.palmPitchEma
      } else {
        this.palmPitchEma = null
        this.prevPalmPitchEma = null
      }
    } else {
      this.palmPitchEma = null
      this.prevPalmPitchEma = null
    }

    return out
  }
}
