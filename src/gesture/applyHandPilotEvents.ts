import type { HandPilotEvent } from './interpretHandGestures'
import { useTrajectoryStore } from '../state/trajectoryStore'

/** Same navigation actions for MediaPipe webcam and WebXR hand tracking. */
export function applyHandPilotEvents(events: HandPilotEvent[]) {
  const {
    focusNextStation,
    focusPrevStation,
    closeStationArInspect,
    forceOpenStationArInspect,
    addGestureDrillOrbitYaw,
    addGestureDrillOrbitPitch,
  } = useTrajectoryStore.getState()
  for (const ev of events) {
    if (ev.kind === 'station_step_next') focusNextStation()
    else if (ev.kind === 'station_step_prev') focusPrevStation()
    else if (ev.kind === 'pinch_close_inspect') {
      closeStationArInspect()
      useTrajectoryStore.setState({ gestureDrillOrbitYaw: 0, gestureDrillOrbitPitch: 0 })
    } else if (ev.kind === 'pinch_release_zoom_station') {
      const idx = useTrajectoryStore.getState().focusedStationIndex
      forceOpenStationArInspect(idx)
    } else if (ev.kind === 'orbit_delta') addGestureDrillOrbitYaw(ev.deltaRad)
    else if (ev.kind === 'orbit_pitch_delta') addGestureDrillOrbitPitch(ev.deltaRad)
  }
}
