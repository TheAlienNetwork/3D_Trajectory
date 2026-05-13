/**
 * Lightweight WebXR capability probe for labelling the hand-gesture pilot UI.
 * Full VR hand-tracked routing is not implemented here — use webcam + MediaPipe below,
 * or extend with `XRSession` + `XRHand` when targeting Quest / Vision Pro browsers.
 */
export type WebXrCaps = { immersiveVr: boolean; immersiveAr: boolean; handTracking: boolean | 'unknown' }

export async function probeWebXrCapabilities(): Promise<WebXrCaps> {
  const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined
  if (!xr) {
    return { immersiveVr: false, immersiveAr: false, handTracking: false }
  }
  const [immersiveVr, immersiveAr] = await Promise.all([
    xr.isSessionSupported?.('immersive-vr').catch(() => false) ?? false,
    xr.isSessionSupported?.('immersive-ar').catch(() => false) ?? false,
  ])
  return {
    immersiveVr: Boolean(immersiveVr),
    immersiveAr: Boolean(immersiveAr),
    handTracking: 'unknown',
  }
}
