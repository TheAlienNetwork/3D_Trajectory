import { useMemo } from 'react'
import { EffectComposer, Bloom, Vignette, ChromaticAberration } from '@react-three/postprocessing'
import { BlendFunction } from 'postprocessing'
import * as THREE from 'three'
import { useTrajectoryStore } from '../../state/trajectoryStore'

/** Cinematic post stack: bloom, vignette, subtle chromatic aberration. */
export function ScenePostFx() {
  const enabled = useTrajectoryStore((s) => s.vizCinematicFx)
  const darkMode = useTrajectoryStore((s) => s.darkMode)
  const offsetInspect = useTrajectoryStore((s) => s.offsetWellInspectLocked)

  const caOffset = useMemo(() => new THREE.Vector2(0.00045, 0.00055), [])

  return (
    <EffectComposer enabled={enabled} enableNormalPass={false} multisampling={0}>
      <Bloom
        blendFunction={BlendFunction.ADD}
        intensity={darkMode ? 0.42 : 0.28}
        luminanceThreshold={darkMode ? 0.32 : 0.42}
        luminanceSmoothing={0.25}
        mipmapBlur
      />
      <Vignette
        blendFunction={BlendFunction.NORMAL}
        eskil={false}
        offset={offsetInspect ? 0.22 : 0.14}
        darkness={offsetInspect ? (darkMode ? 0.62 : 0.48) : darkMode ? 0.52 : 0.38}
      />
      <ChromaticAberration blendFunction={BlendFunction.NORMAL} offset={caOffset} radialModulation={false} />
    </EffectComposer>
  )
}
