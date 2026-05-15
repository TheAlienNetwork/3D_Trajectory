/**
 * World Y of the stitched satellite root `group` in `StitchedGround.tsx`.
 * Subsurface dirt must stay **below** this so aerial tiles are not occluded from above.
 */
export const STITCHED_GROUND_GROUP_Y_M = -0.02
/** Dirt box ceiling stays this far under the imagery plane (m). */
export const SUBSURFACE_TOP_CLEARANCE_BELOW_IMAGERY_M = 0.04

/** WGS84 decimal degrees */
export function validateLatLon(lat: number, lon: number): { ok: boolean; message?: string } {
  if (Number.isNaN(lat) || Number.isNaN(lon)) return { ok: false, message: 'Lat/lon must be numbers' }
  if (lat < -90 || lat > 90) return { ok: false, message: 'Latitude must be between -90 and 90' }
  if (lon < -180 || lon > 180) return { ok: false, message: 'Longitude must be between -180 and 180' }
  return { ok: true }
}

const EARTH_RADIUS = 6378137

export function lonLatToWebMercatorMeters(lon: number, lat: number): { x: number; y: number } {
  const lonRad = (lon * Math.PI) / 180
  const latRad = (lat * Math.PI) / 180
  const x = EARTH_RADIUS * lonRad
  const y = EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + latRad / 2))
  return { x, y }
}

export function latLonToTileXY(lat: number, lon: number, z: number): { x: number; y: number } {
  const latRad = (lat * Math.PI) / 180
  const n = 2 ** z
  const xt = Math.floor(((lon + 180) / 360) * n)
  const yt = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  )
  return { x: xt, y: yt }
}

/** Tile x/y at zoom to lon/lat of NW corner (top-left of tile in screen space). */
export function tileToLonLatNW(x: number, y: number, z: number): { lon: number; lat: number } {
  const n = 2 ** z
  const lon = (x / n) * 360 - 180
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)))
  const lat = (latRad * 180) / Math.PI
  return { lon, lat }
}

export function metersPerPixelAtLat(lat: number, z: number, tileSize = 256): number {
  const latRad = (lat * Math.PI) / 180
  return (Math.cos(latRad) * 2 * Math.PI * EARTH_RADIUS) / (tileSize * 2 ** z)
}

export type TileBboxMercator = {
  minX: number
  maxX: number
  minY: number
  maxY: number
  centerMercX: number
  centerMercY: number
  widthM: number
  heightM: number
}

/** Bbox in Web Mercator meters for a square of tiles around center tile. */
export function tileGridMercatorBbox(
  centerLat: number,
  centerLon: number,
  z: number,
  grid: number,
): TileBboxMercator {
  const g = Math.max(1, Math.floor(grid))
  const { x: cx, y: cy } = latLonToTileXY(centerLat, centerLon, z)
  const half = Math.floor(g / 2)
  const x0 = cx - half
  const y0 = cy - half

  const nw = tileToLonLatNW(x0, y0, z)
  const se = tileToLonLatNW(x0 + g, y0 + g, z)

  const cMerc = lonLatToWebMercatorMeters(centerLon, centerLat)
  const nwMerc = lonLatToWebMercatorMeters(nw.lon, nw.lat)
  const seMerc = lonLatToWebMercatorMeters(se.lon, se.lat)

  const minX = Math.min(nwMerc.x, seMerc.x)
  const maxX = Math.max(nwMerc.x, seMerc.x)
  const minY = Math.min(nwMerc.y, seMerc.y)
  const maxY = Math.max(nwMerc.y, seMerc.y)

  return {
    minX,
    maxX,
    minY,
    maxY,
    centerMercX: cMerc.x,
    centerMercY: cMerc.y,
    widthM: maxX - minX,
    heightM: maxY - minY,
  }
}

/**
 * Tile URL for stitched imagery. Defaults to same-origin `/tiles/...` so `fetch` + canvas
 * stitching stays CORS-safe (Esri tiles are often not readable cross-origin from JS).
 * Vite `server` and `preview` proxy `/tiles` to Esri; production hosts should mirror that
 * or set `VITE_TILE_URL_TEMPLATE` to a CORS-enabled template (`{z}` `{y}` `{x}`).
 */
export function defaultTileUrlTemplate(): string {
  const fromEnv = (import.meta.env.VITE_TILE_URL_TEMPLATE as string | undefined)?.trim()
  if (fromEnv) return fromEnv
  return '/tiles/{z}/{y}/{x}'
}
