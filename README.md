# 3D Trajectory (React Three Fiber + TypeScript)

Directional wellbore visualization with **minimum-curvature** survey integration, **drill string** tube, **free Esri World Imagery** XYZ tiles stitched onto a **3D ground plane** (georeferenced with WGS84 lat/lon), optional **OBJ/GLB** rig at the tie-in, and **wireframe ellipsoid** anticollision styling with coarse **3D separation** readout vs an offset survey.

## Requirements

- **Node.js**: Vite 8 / toolchain targets **Node 20.19+** (or current LTS). Older Node may print engine warnings; upgrade Node if `npm run dev` fails.

## Commands

```bash
npm install
npm run dev
```

Build:

```bash
npm run build
npm run preview
```

## Satellite tiles and CORS

Tiles are stitched with `fetch` + canvas, so responses must be **same-origin or CORS-readable**. The app defaults to **`/tiles/{z}/{y}/{x}`** on your host.

- **`npm run dev` / `npm run preview`:** `vite.config.ts` proxies `/tiles/*` to Esri World Imagery.
- **Production:** add a reverse proxy (or edge rewrite) for `/tiles` → the same Esri `.../MapServer/tile` base URL, **or** set **`VITE_TILE_URL_TEMPLATE`** at build time to a template that includes `{z}`, `{y}`, `{x}` and allows CORS from your site.

Show **Esri attribution** in the UI when using their imagery (see panel copy).

## Coordinates

- **X:** East (m)  
- **Y:** Up (m), surface at `y = 0`  
- **Z:** North (m)  
- **TVD** increases downward; vertices use `y = -TVD`.  
- **Tie-in:** survey origin and map center at `(0, 0, 0)`.

## 3D survey tour (keyboard)

With focus on the **3D view** (not inside a text field):

- **Arrow Down** — next survey station along the sorted MD path  
- **Arrow Up** — previous station  
- **Home** / **End** — first / last station  

The camera **eases** to a side-on view of each station. The sidebar has the same controls as buttons, plus a live readout of MD / Inc / Azi for the focused station.

**Gesture orbit (Hand pilot):** when the experimental webcam / XR hand pilot is running, **palm roll** on an open hand adds extra **yaw** around the station target. **Look up/down** uses **two hands**: one hand stays in a clear **open palm** (anchor), the other **tilts** (wrist↔middle finger) — that works in the normal survey view and while **zoomed into station AR inspect** (orbit is no longer disabled in inspect mode).

**Near-surface stations** (first station, shallow MD, or shallow TVD) automatically use a **wider camera pullback** so the satellite ground texture stays sharper and less “under the microscope”.

## Dark / light theme

- **Futuristic dark** (default): deep space background, neon trajectory read, cooler map tint, purple-tinted anticollision wireframes.
- **Light**: blueprint-style panel and softer scene lighting.
- Toggle from the **glowing 3D switch** near the pad in the scene, or the **“Futuristic dark mode”** checkbox in the panel header (both stay in sync).

## CSV import

Header row required. Columns are auto-matched if names contain (case-insensitive): **MD**, **Inc**, **Azi** (e.g. `MD`, `INCL`, `AZIMUTH`).

## License / imagery

Satellite tiles are subject to the **provider’s terms**. This project does not redistribute imagery.
