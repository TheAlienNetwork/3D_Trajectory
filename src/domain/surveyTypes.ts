/** Single survey station; angles in degrees, MD in meters (or same unit as trajectory math). */
export type SurveyStation = {
  md: number
  inc: number
  azi: number
}

export type TrajectoryResult = {
  points: { x: number; y: number; z: number }[]
  tangents: { x: number; y: number; z: number }[]
  cumulativeMd: number[]
}
