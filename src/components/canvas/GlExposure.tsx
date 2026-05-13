import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { useTrajectoryStore } from '../../state/trajectoryStore'

/** Match renderer exposure to dark / light theme. */
export function GlExposure() {
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const cinematicFx = useTrajectoryStore((s) => s.vizCinematicFx)
  const gl = useThree((s) => s.gl)

  useEffect(() => {
    const base = darkMode ? 0.86 : 1.14
    gl.toneMappingExposure = cinematicFx ? base * 0.93 : base
  }, [darkMode, cinematicFx, gl])

  return null
}
