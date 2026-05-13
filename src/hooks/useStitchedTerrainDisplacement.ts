import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { latLonToTileXY } from '../domain/geo'

export type TerrainDispState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'skipped' }
  | { status: 'error'; message: string }
  | {
      status: 'ready'
      displacementTexture: THREE.CanvasTexture
      displacementScale: number
      displacementBias: number
    }

const TILE = 256

/** Mapbox Terrain-RGB decoding (meters above datum). */
function decodeTerrainRgbMeters(r: number, g: number, b: number) {
  return -10000 + (r * 256 * 256 + g * 256 + b) * 0.1
}

function buildMapboxTerrainUrl(z: number, x: number, y: number, token: string) {
  return `https://api.mapbox.com/v4/mapbox.terrain-rgb/${z}/${x}/${y}.pngraw?access_token=${encodeURIComponent(token)}`
}

async function fetchTilesWithConcurrency(jobs: Array<() => Promise<void>>, concurrency: number) {
  let next = 0
  async function worker() {
    while (true) {
      const i = next++
      if (i >= jobs.length) break
      await jobs[i]!()
    }
  }
  const n = Math.max(1, Math.min(concurrency, jobs.length))
  await Promise.all(Array.from({ length: n }, () => worker()))
}

/** Vertical exaggeration applied to physical elevation span (dimensionless). */
const TERRAIN_EXAGGERATION = 1.35

/**
 * Stitches Mapbox Terrain-RGB tiles (same grid as satellite) into a grayscale
 * displacement map and returns scale/bias for MeshPhysicalMaterial.
 *
 * Set `VITE_MAPBOX_ACCESS_TOKEN` in `.env` — otherwise status is `skipped` (flat ground).
 */
export function useStitchedTerrainDisplacement(
  lat: number,
  lon: number,
  zoom: number,
  grid: number,
): TerrainDispState {
  const token = useMemo(
    () => (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN as string | undefined)?.trim(),
    [],
  )

  const odd = useMemo(() => {
    const g = Math.max(1, Math.floor(grid))
    return g % 2 === 0 ? g + 1 : g
  }, [grid])

  const [state, setState] = useState<TerrainDispState>({ status: 'idle' })

  useEffect(() => {
    if (!token) {
      setState({ status: 'skipped' })
      return
    }

    let cancelled = false
    setState({ status: 'loading' })

    const { x: cx, y: cy } = latLonToTileXY(lat, lon, zoom)
    const half = Math.floor(odd / 2)
    const x0 = cx - half
    const y0 = cy - half

    const wPx = TILE * odd
    const hPx = TILE * odd
    const heights = new Float32Array(wPx * hPx)

    const jobs: Array<() => Promise<void>> = []
    for (let j = 0; j < odd; j++) {
      for (let i = 0; i < odd; i++) {
        const xt = x0 + i
        const yt = y0 + j
        const url = buildMapboxTerrainUrl(zoom, xt, yt, token)
        jobs.push(() =>
          fetch(url)
            .then((r) => {
              if (!r.ok) throw new Error(`Terrain ${r.status}`)
              return r.blob()
            })
            .then(async (blob) => {
              const bmp = await createImageBitmap(blob)
              if (cancelled) {
                bmp.close()
                return
              }
              const c = document.createElement('canvas')
              c.width = TILE
              c.height = TILE
              const ctx = c.getContext('2d', { willReadFrequently: true })
              if (!ctx) {
                bmp.close()
                return
              }
              ctx.drawImage(bmp, 0, 0, TILE, TILE)
              bmp.close()
              const img = ctx.getImageData(0, 0, TILE, TILE)
              for (let yy = 0; yy < TILE; yy++) {
                for (let xx = 0; xx < TILE; xx++) {
                  const p = (yy * TILE + xx) * 4
                  const r = img.data[p]!
                  const g = img.data[p + 1]!
                  const b = img.data[p + 2]!
                  const gx = i * TILE + xx
                  const gy = j * TILE + yy
                  heights[gy * wPx + gx] = decodeTerrainRgbMeters(r, g, b)
                }
              }
            }),
        )
      }
    }

    fetchTilesWithConcurrency(jobs, 6)
      .then(() => {
        if (cancelled) return
        const cxPx = Math.floor(wPx / 2)
        const cyPx = Math.floor(hPx / 2)
        const anchor = heights[cyPx * wPx + cxPx] ?? 0

        let minR = Number.POSITIVE_INFINITY
        let maxR = Number.NEGATIVE_INFINITY
        for (let i = 0; i < heights.length; i++) {
          const rel = heights[i]! - anchor
          heights[i] = rel
          if (rel < minR) minR = rel
          if (rel > maxR) maxR = rel
        }
        const span = Math.max(maxR - minR, 0.5)
        const outCanvas = document.createElement('canvas')
        outCanvas.width = wPx
        outCanvas.height = hPx
        const octx = outCanvas.getContext('2d')
        if (!octx) {
          setState({ status: 'error', message: 'Terrain canvas unavailable' })
          return
        }
        const outImg = octx.createImageData(wPx, hPx)
        for (let i = 0; i < heights.length; i++) {
          const t = (heights[i]! - minR) / span
          const g = Math.max(0, Math.min(255, Math.round(t * 255)))
          const p = i * 4
          outImg.data[p] = g
          outImg.data[p + 1] = g
          outImg.data[p + 2] = g
          outImg.data[p + 3] = 255
        }
        octx.putImageData(outImg, 0, 0)

        const texture = new THREE.CanvasTexture(outCanvas)
        texture.colorSpace = THREE.NoColorSpace
        texture.generateMipmaps = true
        texture.minFilter = THREE.LinearMipmapLinearFilter
        texture.magFilter = THREE.LinearFilter
        texture.wrapS = THREE.ClampToEdgeWrapping
        texture.wrapT = THREE.ClampToEdgeWrapping
        texture.needsUpdate = true

        const displacementScale = span * TERRAIN_EXAGGERATION
        const displacementBias = minR * TERRAIN_EXAGGERATION

        setState({
          status: 'ready',
          displacementTexture: texture,
          displacementScale,
          displacementBias,
        })
      })
      .catch((e: Error) => {
        if (!cancelled) setState({ status: 'error', message: e.message })
      })

    return () => {
      cancelled = true
    }
  }, [lat, lon, zoom, odd, token])

  return state
}
