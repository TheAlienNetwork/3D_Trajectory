import { useFrame } from '@react-three/fiber'
import { useTrajectoryStore } from '../../state/trajectoryStore'

/** Advances drill-string window along the hole when presentation run is active. */
export function DrillRunDriver() {
  const tick = useTrajectoryStore((s) => s.tickVizDrillRun)
  useFrame((_, dt) => {
    tick(dt)
  })
  return null
}
