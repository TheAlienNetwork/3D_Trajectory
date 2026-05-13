import type { HandPilotEvent } from './interpretHandGestures'

type CooldownKey = 'station_nav' | 'pinch_close_inspect' | 'pinch_release_zoom_station'

const COOLDOWN_NAV_MS = 420
const COOLDOWN_CLOSE_MS = 420
const COOLDOWN_PINCH_MS = 720
const SWIPE_WINDOW = 12

const PINCH_MAX_WRIST_SPEED = 0.44
const PINCH_MIN_HOLD_MS = 205
const PINCH_MIN_HOLD_SLOW_WRIST_MS = 400

function wristRegressionV(ring: { x: number; y: number; z: number; t: number }[]): { vx: number; vy: number } {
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

function dist3(a: DOMPointReadOnly, b: DOMPointReadOnly) {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const dz = a.z - b.z
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

function fingerExtendedM(
  wrist: DOMPointReadOnly,
  tip: DOMPointReadOnly | null,
  pip: DOMPointReadOnly | null,
): boolean {
  if (!tip || !pip) return false
  const dTip = dist3(tip, wrist)
  const dPip = dist3(pip, wrist)
  return dTip > dPip * 1.11
}

function closedFistM(
  w: DOMPointReadOnly,
  it: DOMPointReadOnly | null,
  ip: DOMPointReadOnly | null,
  mt: DOMPointReadOnly | null,
  mp: DOMPointReadOnly | null,
  rt: DOMPointReadOnly | null,
  rp: DOMPointReadOnly | null,
  pt: DOMPointReadOnly | null,
  pp: DOMPointReadOnly | null,
): boolean {
  return (
    !fingerExtendedM(w, it, ip) &&
    !fingerExtendedM(w, mt, mp) &&
    !fingerExtendedM(w, rt, rp) &&
    !fingerExtendedM(w, pt, pp)
  )
}

type HandPoseMem = { prevOpen: boolean; prevFist: boolean }

export class XrHandGestureInterpreter {
  private wristRing: { x: number; y: number; z: number; t: number }[] = []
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

  private getP(frame: XRFrame, refSpace: XRReferenceSpace, hand: XRHand, joint: string): XRPose | null {
    try {
      const space = (hand as unknown as { get(name: string): XRJointSpace | undefined }).get(joint)
      if (!space) return null
      return frame.getPose(space, refSpace) ?? null
    } catch {
      return null
    }
  }

  /**
   * @param handIndex 0 = primary (pinch zoom-in wrist guard, orbit); 1 = second tracked hand (station / close gestures only).
   */
  interpretFrame(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    inputSource: XRInputSource,
    nowMs: number,
    handIndex: 0 | 1 = 0,
  ): HandPilotEvent[] {
    const out: HandPilotEvent[] = []
    const hand = inputSource.hand
    if (!hand) return out
    const primary = handIndex === 0
    const mem = this.handMem[handIndex]!

    const wristPose = this.getP(frame, refSpace, hand, 'wrist')
    const thumbTip = this.getP(frame, refSpace, hand, 'thumb-tip')
    const indexTip = this.getP(frame, refSpace, hand, 'index-finger-tip')
    const middleTip = this.getP(frame, refSpace, hand, 'middle-finger-tip')
    const middlePip = this.getP(frame, refSpace, hand, 'middle-finger-phalanx-proximal')
    const indexPip = this.getP(frame, refSpace, hand, 'index-finger-phalanx-proximal')
    const ringTip = this.getP(frame, refSpace, hand, 'ring-finger-tip')
    const ringPip = this.getP(frame, refSpace, hand, 'ring-finger-phalanx-proximal')
    const pinkyTip = this.getP(frame, refSpace, hand, 'pinky-finger-tip')
    const pinkyPip = this.getP(frame, refSpace, hand, 'pinky-finger-phalanx-proximal')

    if (!wristPose) {
      if (primary) {
        this.wristRing = []
        this.palmAngleEma = null
        this.prevPalmAngleEma = null
        this.palmPitchEma = null
        this.prevPalmPitchEma = null
      }
      return out
    }

    const w = wristPose.transform.position
    const tt = thumbTip?.transform.position
    const it = indexTip?.transform.position
    const mt = middleTip?.transform.position
    const mp = middlePip?.transform.position
    const ip = indexPip?.transform.position
    const rt = ringTip?.transform.position
    const rp = ringPip?.transform.position
    const pt = pinkyTip?.transform.position
    const pp = pinkyPip?.transform.position

    if (!tt || !it || !mt || !mp || !ip || !rt || !rp || !pt || !pp) {
      return out
    }

    const pinchDist = dist3(tt, it)
    const pinchClosed = pinchDist < 0.034
    const pinchOpen = pinchDist > 0.078

    let pinchHeldMs = 0
    let pinchReleaseEdge = false
    let wristSpeed = 0

    if (primary) {
      this.wristRing.push({ x: w.x, y: w.y, z: w.z, t: nowMs })
      while (this.wristRing.length > SWIPE_WINDOW) this.wristRing.shift()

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
    }

    const pClosed = pinchDist < 0.034
    const pOpen = pinchDist > 0.078
    const extIdx = fingerExtendedM(w, it, ip)
    const extMid = fingerExtendedM(w, mt, mp)
    const extRing = fingerExtendedM(w, rt, rp)
    const extPinky = fingerExtendedM(w, pt, pp)
    const openPalm = extIdx && extMid && extRing && extPinky && pOpen
    const fist = closedFistM(w, it, ip, mt, mp, rt, rp, pt, pp)

    let consumed = false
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

    if (consumed) {
      this.suppressPinchUntilMs = nowMs + 480
      if (primary) {
        this.wristRing = []
        this.pinchWasClosed = false
        this.pinchCloseEnteredAt = null
      }
    }

    const pinchAllowedByMotion =
      primary &&
      pinchReleaseEdge &&
      nowMs >= this.suppressPinchUntilMs &&
      (wristSpeed < PINCH_MAX_WRIST_SPEED || pinchHeldMs >= PINCH_MIN_HOLD_SLOW_WRIST_MS) &&
      pinchHeldMs >= PINCH_MIN_HOLD_MS &&
      this.canEmit('pinch_release_zoom_station', nowMs)

    if (pinchAllowedByMotion && !consumed) {
      out.push({ kind: 'pinch_release_zoom_station' })
      this.mark('pinch_release_zoom_station', nowMs)
    }

    if (primary && openPalm) {
      const raw = Math.atan2(mt.y - mp.y, mt.x - mp.x)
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
    } else if (primary) {
      this.palmAngleEma = null
      this.prevPalmAngleEma = null
    }

    return out
  }

  /** Clear two-hand pitch smoothing when only one XR hand is tracked. */
  resetPairPitchEma() {
    this.palmPitchEma = null
    this.prevPalmPitchEma = null
  }

  /**
   * Two-hand pitch: one hand open palm, the other tilts (wrist→middle finger in space).
   * Call once per XR frame after per-hand `interpretFrame`, when two hand sources exist.
   */
  emitPairHandPitchDelta(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    srcA: XRInputSource,
    srcB: XRInputSource,
    nowMs: number,
  ): HandPilotEvent[] {
    const out: HandPilotEvent[] = []
    const sa = this.sampleOpenPalmAndWristMiddle(frame, refSpace, srcA)
    const sb = this.sampleOpenPalmAndWristMiddle(frame, refSpace, srcB)
    if (!sa || !sb) {
      this.palmPitchEma = null
      this.prevPalmPitchEma = null
      return out
    }
    let tilt: { w: DOMPointReadOnly; mt: DOMPointReadOnly } | null = null
    if (sa.openPalm && !sb.openPalm) tilt = { w: sb.w, mt: sb.mt }
    else if (sb.openPalm && !sa.openPalm) tilt = { w: sa.w, mt: sa.mt }
    else if (sa.openPalm && sb.openPalm) tilt = { w: sb.w, mt: sb.mt }
    else {
      this.palmPitchEma = null
      this.prevPalmPitchEma = null
      return out
    }

    const horiz = Math.hypot(tilt.mt.x - tilt.w.x, tilt.mt.z - tilt.w.z) + 0.02
    const pitchRaw = Math.atan2(tilt.mt.y - tilt.w.y, horiz)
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
    return out
  }

  private sampleOpenPalmAndWristMiddle(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    inputSource: XRInputSource,
  ): { openPalm: boolean; w: DOMPointReadOnly; mt: DOMPointReadOnly } | null {
    const hand = inputSource.hand
    if (!hand) return null
    const wristPose = this.getP(frame, refSpace, hand, 'wrist')
    const thumbTip = this.getP(frame, refSpace, hand, 'thumb-tip')
    const indexTip = this.getP(frame, refSpace, hand, 'index-finger-tip')
    const middleTip = this.getP(frame, refSpace, hand, 'middle-finger-tip')
    const middlePip = this.getP(frame, refSpace, hand, 'middle-finger-phalanx-proximal')
    const indexPip = this.getP(frame, refSpace, hand, 'index-finger-phalanx-proximal')
    const ringTip = this.getP(frame, refSpace, hand, 'ring-finger-tip')
    const ringPip = this.getP(frame, refSpace, hand, 'ring-finger-phalanx-proximal')
    const pinkyTip = this.getP(frame, refSpace, hand, 'pinky-finger-tip')
    const pinkyPip = this.getP(frame, refSpace, hand, 'pinky-finger-phalanx-proximal')
    if (!wristPose) return null
    const w = wristPose.transform.position
    const tt = thumbTip?.transform.position
    const it = indexTip?.transform.position
    const mt = middleTip?.transform.position
    const mp = middlePip?.transform.position
    const ip = indexPip?.transform.position
    const rt = ringTip?.transform.position
    const rp = ringPip?.transform.position
    const pt = pinkyTip?.transform.position
    const pp = pinkyPip?.transform.position
    if (!tt || !it || !mt || !mp || !ip || !rt || !rp || !pt || !pp) return null
    const pinchDist = dist3(tt, it)
    const pinchOpen = pinchDist > 0.078
    const extIdx = fingerExtendedM(w, it, ip)
    const extMid = fingerExtendedM(w, mt, mp)
    const extRing = fingerExtendedM(w, rt, rp)
    const extPinky = fingerExtendedM(w, pt, pp)
    const openPalm = extIdx && extMid && extRing && extPinky && pinchOpen
    return { openPalm, w, mt }
  }
}
