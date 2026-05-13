import type { TrajectoryResult } from './surveyTypes'

/**
 * World Y of the highest pad kickoff among main / offset / extra pads (m).
 * Scene uses Y up; survey TVD maps to negative Y down-hole.
 */
export function maxPadKickoffSurfaceY(
  main: TrajectoryResult | null,
  offset: TrajectoryResult | null,
  extras: { trajectory: TrajectoryResult | null }[],
): number {
  let y = -Number.MAX_VALUE
  const m0 = main?.points?.[0]
  if (m0) y = Math.max(y, m0.y)
  const o0 = offset?.points?.[0]
  if (o0) y = Math.max(y, o0.y)
  for (const b of extras) {
    const p0 = b.trajectory?.points?.[0]
    if (p0) y = Math.max(y, p0.y)
  }
  return y > -Number.MAX_VALUE / 2 ? y : 0
}

/** Slight lift above kickoff Y so the cross-section reads with the aerial “lid” removed. */
export const MAP_CROSS_SECTION_Y_OFFSET = 0.16

export function mapCrossSectionWorldY(
  main: TrajectoryResult | null,
  offset: TrajectoryResult | null,
  extras: { trajectory: TrajectoryResult | null }[],
): number {
  return maxPadKickoffSurfaceY(main, offset, extras) + MAP_CROSS_SECTION_Y_OFFSET
}
