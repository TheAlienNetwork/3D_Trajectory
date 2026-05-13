import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import {
  defaultTileUrlTemplate,
  latLonToTileXY,
  tileGridMercatorBbox,
} from '../domain/geo'

export type StitchedTextureState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; texture: THREE.CanvasTexture; widthM: number; heightM: number }

const TILE = 256

function buildTileUrl(template: string, z: number, x: number, y: number) {
  return template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))
}

/** Bounded concurrency for tile fetches (stable vs firing every request at once). */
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

export function useStitchedSatelliteTexture(
  lat: number,
  lon: number,
  zoom: number,
  grid: number,
): StitchedTextureState {
  const template = useMemo(() => defaultTileUrlTemplate(), [])
  const odd = (() => {
    const g = Math.max(1, Math.floor(grid))
    return g % 2 === 0 ? g + 1 : g
  })()

  const [state, setState] = useState<StitchedTextureState>({ status: 'idle' })

  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading' })

    const { x: cx, y: cy } = latLonToTileXY(lat, lon, zoom)
    const half = Math.floor(odd / 2)
    const x0 = cx - half
    const y0 = cy - half
    const bbox = tileGridMercatorBbox(lat, lon, zoom, odd)

    const canvas = document.createElement('canvas')
    canvas.width = TILE * odd
    canvas.height = TILE * odd
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      setState({ status: 'error', message: 'Canvas 2D not available' })
      return () => {
        cancelled = true
      }
    }

    const jobs: Array<() => Promise<void>> = []
    for (let j = 0; j < odd; j++) {
      for (let i = 0; i < odd; i++) {
        const xt = x0 + i
        const yt = y0 + j
        const url = buildTileUrl(template, zoom, xt, yt)
        jobs.push(() =>
          fetch(url)
            .then((r) => {
              if (!r.ok) throw new Error(`${r.status} ${url}`)
              return r.blob()
            })
            .then(async (blob) => {
              const bmp = await createImageBitmap(blob)
              if (cancelled) {
                bmp.close()
                return
              }
              ctx.imageSmoothingEnabled = true
              ctx.imageSmoothingQuality = 'high'
              ctx.drawImage(bmp, i * TILE, j * TILE, TILE, TILE)
              bmp.close()
            }),
        )
      }
    }

    fetchTilesWithConcurrency(jobs, 8)
      .then(() => {
        if (cancelled) return
        const texture = new THREE.CanvasTexture(canvas)
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = 16
        texture.generateMipmaps = false
        texture.minFilter = THREE.LinearFilter
        texture.magFilter = THREE.LinearFilter
        texture.needsUpdate = true
        setState({
          status: 'ready',
          texture,
          widthM: bbox.widthM,
          heightM: bbox.heightM,
        })
      })
      .catch((e: Error) => {
        if (!cancelled) setState({ status: 'error', message: e.message })
      })

    return () => {
      cancelled = true
    }
  }, [lat, lon, zoom, odd, template])

  return state
}
