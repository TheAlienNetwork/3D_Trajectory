# Three.js scene logic — porting guide

This document describes how this project builds the **satellite ground plane**, **wellhead peepholes**, **anticollision envelopes**, **subsurface dirt block**, **time-driven effects**, and how **Zustand store flags** and **sidebar UI** tie into the canvas. It also summarizes **Nera** (voice), the **command palette**, and **survey-stations panel** motion so ported apps can match behavior.

---

## 1. Scene coordinate system and trajectory

- **X** = East (meters)  
- **Y** = Up (meters)  
- **Z** = North (meters)  
- Survey **TVD** (positive downward) maps to vertex **Y = −TVD** (see `buildTrajectoryPolyline` in `src/domain/trajectoryMath.ts`).

All map extents, the ground mesh, and the subsurface box use the **same origin-centered XZ frame** as the trajectory polyline.

---

## 2. Satellite map plane

### 2.1 Tile grid and Mercator footprint

- Site **WGS84** `lat`, `lon`, zoom `z`, and odd tile count `N` (forced odd so there is a center tile) define a square of `N×N` web map tiles.
- `latLonToTileXY`, `tileGridMercatorBbox`, and related helpers live in `src/domain/geo.ts`.
- **Width / height in meters** for the ground rectangle come from the Web Mercator bounding box of that tile square (`widthM`, `heightM`), not from degrees directly.

### 2.2 Stitching raster tiles into one texture

- Hook: `src/hooks/useStitchedSatelliteTexture.ts`.
- Fetches each tile image (bounded concurrency), draws them into a **single 2D canvas** (`odd × tileSize` pixels, e.g. 256 px per tile).
- Produces a `THREE.CanvasTexture` plus `widthM` / `heightM` for geometry sizing.

### 2.3 Ground mesh transform

- Component: `src/components/surface/StitchedGround.tsx`.
- `PlaneGeometry(widthM, heightM, segmentsX, segmentsY)` in the mesh’s **local space** lies in XY; the mesh uses **`rotation={[-π/2, 0, 0]}`** so the plane lies in **XZ**, with **normal +Y** (horizontal “ground”).
- Parent group offset **`[0, -0.02, 0]`** avoids z-fighting with other surface-aligned objects.
- Optional **displacement** from `useStitchedTerrainDisplacement` scales vertical bump along **world +Y** on the same plane.

### 2.4 Ground material and global opacity

- `MeshPhysicalMaterial` with the stitched texture as `map`.
- **`surfaceMapOpacity`** (store, 0–1) is applied every frame in `useFrame` so the entire map can be faded for UI (“see-through map”).

---

## 3. Wellhead peepholes (circular cutouts + rim)

### 3.1 Idea

Two independent **circular holes** in the satellite material (main wellhead and offset / pad wellhead), implemented as **fragment shader discards** in tangent space of the map, using **world XZ** distance from each hole center.

### 3.2 Shader patch (`installGroundPeepholeShader`)

- File: `StitchedGround.tsx`, function `installGroundPeepholeShader(mat)`.
- **`onBeforeCompile`** extends the standard physical material:
  - **Vertex:** after displacement, sets `vHoleWPos = (modelMatrix * vec4(transformed, 1.0)).xyz`.
  - **Fragment:** after `#include <map_fragment>`:
    - `d0 = distance(vHoleWPos.xz, uHoleCenter0)` — main hole.
    - `d1 = distance(vHoleWPos.xz, uHoleCenter1)` — offset / hovered pad hole.
    - If inside either radius → **`discard`** (see-through to whatever is behind, e.g. subsurface or sky).
    - Outside: optional **rim glow** using `smoothstep` on `d - uHoleRadius` and **`sin(uMapTime * ω)`** for a subtle animated edge.

### 3.3 Uniforms (CPU → GPU)

| Uniform | Role |
|--------|------|
| `uHoleCenter0` | Main wellhead **(x, z)** in world meters |
| `uHoleRadius0` | Main hole radius (0 = closed) |
| `uHoleCenter1` | Offset / pad hole center **(x, z)** |
| `uHoleRadius1` | Offset hole radius |
| `uMapTime` | `elapsedTime` for rim animation |

Each frame, `useFrame` updates centers from trajectory first points, radii from UI state (open vs hover), and `uMapTime`.

### 3.4 Pointer hover vs click-to-open

- **`onPointerMove`** on the ground mesh: project hit to XZ; if within **`WELLHEAD_HOVER_M`** (34 m) of main or nearest offset head, update store (`setSurfacePeepholeHoverState`) so the hover hole follows the pad offset head when applicable.
- Click / keyboard flows toggle **locked open** peepholes (different store flags from pure hover).

### 3.5 Decorative rings (optional visual)

- Separate thin **ring meshes** at wellhead `(x, y+0.12, z)` with additive materials; opacity driven by same open/hover radii for a “portal” readout (not required for the core discard logic).

---

## 4. Anticollision “orbs” (wireframe envelopes)

### 4.1 Ellipsoid mode — `AnticollisionEllipsoids`

- File: `src/components/anticollision/AnticollisionEllipsoids.tsx`.
- For each station index `i += everyN`, place a **`sphereGeometry(1)`** at trajectory point `pts[i]`.
- **Scale** = `(sigmaEast * c2c, sigmaDown * c2c, sigmaNorth * c2c)` in scene axes **(X, Y, Z)** = **(E, TVD-down as Y, N)** — so the sphere becomes an axis-aligned ellipsoid in East / vertical / North.
- `c2c` = `max(0.25, c2cSeparationFactor)` from store.
- **Material:** `MeshBasicMaterial`, `wireframe: true`, `transparent: true`, `depthWrite: false`, `toneMapped: false`.
- **Pulse animation (`useFrame`):**  
  `opacity = clamp(baseOpacity * (1 + stress * 0.38 * sin(t * 2.8)), 0.12, 0.95)`  
  where `stress` is `clearanceStress01` in `[0,1]` (tighter pad clearance → stronger pulse).

### 4.2 Crossed-ellipse mode — `AnticollisionCrossedEllipses`

- File: `src/components/anticollision/AnticollisionCrossedEllipses.tsx`.
- Same station sampling and σ scaling; at each station a **group** contains **three `torusGeometry` rings**:
  - XY plane (East–vertical),
  - XZ plane (East–North), rotated π/2 around X,
  - YZ plane (vertical–North), rotated π/2 around Y.  
  Each torus is scaled by the corresponding pair of semiaxes so the three rings suggest **orthogonal ellipse sections**.
- Opacity pulse uses **`sin(t * 3.1)`** with slightly different stress coefficient (`0.45`).

### 4.3 Toggling

- Wrapped in `if (!showAnticollision) return null` from store.

---

## 5. Subsurface dirt block (opaque volume)

- Component: `src/components/surface/SubsurfaceFormation.tsx`.
- **Footprint:** `max(Mercator map half-extent, max |E|/|N| over all survey points + drill-tube pad)` in X and Z so every well and the BHA window stay inside the prism; full map tile extent is the minimum size.
- **Vertical extent:** top just below highest pad kickoff (with tube clearance); bottom below deepest survey TVD and/or a minimum depth below surface (see constants in file).
- **Look:** procedural canvas textures for albedo, bump, roughness; `MeshPhysicalMaterial`.
- **Rendering:** opaque dirt uses **`depthWrite: true`**, **`transparent: false`**, **`opacity: 1`** so it participates in the depth buffer like solid formation.

### 5.1 Toggle: remove the large subsurface prism

- **Store:** `showSubsurfaceDirt` (boolean, default `true`) and `setShowSubsurfaceDirt` in `src/state/trajectoryStore.ts`.
- **Scene:** `src/components/canvas/MainCanvas.tsx` renders `<SubsurfaceFormation />` only when `showSubsurfaceDirt` is true. When false, the **global brown formation prism** is omitted entirely; the satellite map, wells, and other meshes are unchanged.
- **UI:** `src/components/surveys/SurveyPanel.tsx` — **Site** section includes a checkbox labeled **Show subsurface dirt volume** bound to that flag (next to map opacity).

### 5.2 Peephole excavation volumes (still “dirt” at the wellhead)

- Component: `src/components/surface/PeepholeExcavationVolumes.tsx` — **always mounted** from `MainCanvas` regardless of `showSubsurfaceDirt`.
- These meshes are the **cylindrical pit / void** geometry under the **shader-discarded** circular map holes (main, offset, hovered pad). They use vertex colors for pit-wall dirt and a deep “air shaft” so the peephole view reads as open space, not the solid `SubsurfaceFormation` block.
- **Porting note:** if you need one control to hide **all** brown fill (prism + pit walls), gate `PeepholeExcavationVolumes` with the same or a second store flag in `MainCanvas.tsx`.

---

## 6. Cross-section “under map” mode (removed)

An earlier build toggled satellite visibility when the camera passed under a shallow slab beneath the map. That flow was removed so the **satellite plane always stays visible**; subsurface dirt is sized independently (see §5).

---

## 7. Animations and drivers (summary table)

| System | Mechanism | Key file(s) |
|--------|------------|-------------|
| **Drill run progress** | `useFrame` → `tickVizDrillRun(dt)` advances `vizDrillRunProgress01` | `DrillRunDriver.tsx`, `trajectoryStore.ts` |
| **Drill string window** | `DrillStringTube` samples `CatmullRomCurve3` between normalized `windowStartT` and `windowStartT + alongHole` along the hole | `WellboreTube.tsx` |
| **Drill helix wobble** | `onBeforeCompile` vertex shader: small sinusoidal offset along binormal vs `uDrillTime`, gated by `uHelixAmp` | `WellboreTube.tsx` `installDrillHelixWobble` |
| **Drill material shimmer** | `useFrame` tweaks `emissiveIntensity` on drill material | `WellboreTube.tsx` |
| **Peephole rim** | Fragment shader `sin(uMapTime * …)` on rim term | `StitchedGround.tsx` |
| **Anticollision wire opacity** | `useFrame` → `sin(elapsedTime * ω)` scaled by stress | `AnticollisionEllipsoids.tsx`, `AnticollisionCrossedEllipses.tsx` |
| **Offset glass portal** | `useFrame`: ramp `fadeT`, fade mesh opacity, then call `hideOffsetGlassPortalVisual` | `OffsetWellGlassPortal.tsx` |
| **Station AR pulse** | On open, `pulseRef` decays; `useFrame` scales orb group with `sin` wobble | `StationMarkers.tsx` |
| **Theme toggle 3D** | `useFrame`: `MathUtils.damp` on knob X and ring `emissiveIntensity` | `ThemeToggle3D.tsx` |
| **Camera framing** | `@react-three/drei` `CameraControls` + imperative `setLookAt` / transitions from survey state | `SurveyCameraRig.tsx` |
| **Exposure** | `gl.toneMappingExposure` from dark/light + cinematic FX | `GlExposure.tsx` |
| **Post stack** | `@react-three/postprocessing` Bloom, Vignette, ChromaticAberration when enabled | `ScenePostFx.tsx` |
| **Survey stations sidebar** | CSS keyframes + transitions (section reveal, aurora `::before`, staggered table rows, cell hover/focus); `@media (prefers-reduced-motion: reduce)` disables heavy motion | `src/index.css` (`.survey-stations-section`, related selectors) |

---

## 8. Application shell: Nera, command palette, and store ↔ scene

### 8.1 Nera voice assistant

- **UI:** `src/components/nera/NeraVoiceAssistant.tsx` (FAB + panel), wired from `src/App.tsx`.
- **Speech output:** `src/components/nera/neraSpeech.ts` — `speakAsNera`, `cancelNeraSpeech`, voice selection helpers.
- **Recognition:** Uses the browser **Web Speech API** (`SpeechRecognition` / `webkitSpeechRecognition`) with a small Type-safe wrapper interface for constructors and events.
- **Intent parsing:** `src/components/nera/neraIntents.ts` — e.g. `parseStationIndexFromSpeech` maps phrases like “go to station 4”, “analyze station 4”, ordinals, and digit words to a **0-based** station index capped by survey length.
- **Store calls:** Commands dispatch into `useTrajectoryStore` — notably `goToSurveyStation(well, index)` and `forceOpenStationArInspect(index)` for navigation vs opening the **main-bore station AR inspect** overlay.

### 8.2 Command palette

- **Component:** `src/components/nera/CommandPalette.tsx` — global keyboard shortcut (**Ctrl+K** / **Cmd+K** pattern as implemented in code) for quick actions; footer reminds users **Esc** closes the palette and Nera can handle natural language.

### 8.3 Key trajectory store actions (camera + overlays)

| Action | Behavior |
|--------|----------|
| `goToSurveyStation(well, index)` | Sets `cameraFollowWell`, clamps `focusedStationIndex` to the chosen trajectory, **closes** station AR inspect, C2C popover, offset glass portal, and **both** locked map peepholes so the camera move is clean. |
| `forceOpenStationArInspect(index)` | Main trajectory only: sets `focusedStationIndex`, opens `stationArInspectOpen`, stamps `stationInspectOpenedAt`, clears competing portal/peephole/popover state. |
| `openStationArInspect` / `closeStationArInspect` | Toggle or close with close-animation timestamp (`stationInspectCloseAnimUntil`). |

Other viz flags used by the canvas and panel include **`vizCinematicFx`** (post stack + exposure path in `GlExposure.tsx` / `ScenePostFx.tsx`), **`vizDrillRunActive`**, **`vizProceduralDrillMotion`**, and **`surfaceMapOpacity`** (see §2.4).

### 8.4 Survey stations panel (markup + “cinematic” CSS)

- **Markup:** `src/components/surveys/SurveyPanel.tsx` — section `survey-stations-section` with tablists for main/offset and nested **Stations / Drill string** tabs on main bore.
- **Styling:** `src/index.css` — layered **conic-gradient** pseudo-element (slow rotation), **section entrance** (blur/translate easing), **glass rail** around the primary well tabs, **staggered** `tbody tr` `survey-row-rise` delays, **row hover** lift/shadow, **`.cell`** hover and `:focus-visible` rings for keyboard users, **subpanel** `survey-subpanel-in` with slightly longer duration and blur, **table-wrap** hover lift. **`prefers-reduced-motion: reduce`** turns off the listed animations and resets transforms/opacity on the survey table so accessibility settings are respected.

---

## 9. Minimal porting checklist (vanilla Three.js)

1. **Build Mercator bbox** for your tile square → plane `width`, `depth` in meters.  
2. **Stitch tiles** to one texture; **PlaneGeometry(w, d)**; rotate **−90° around X**; place at desired world Y.  
3. **Peephole:** inject `varying` world position; in fragment after albedo, **discard** if `distance(xz, center) < r` for each hole; optional rim with `sin(time)`.  
4. **Trajectory:** same ENU / Y-up convention; sample polyline every **N** stations.  
5. **Ellipsoids:** unit sphere mesh, **`scale.set(sE*c2c, sD*c2c, sN*c2c)`**, wireframe material, animate opacity in render loop.  
6. **Drill window:** reparameterize curve 0–1; **`getPoint(u)`** along segment; **tube** along polyline.  
7. **Opaque subsurface:** box XZ = max(map extent, trajectory hull + tube pad); height from surface down; solid material with **depth write on**.
8. **Optional:** separate boolean to **skip drawing** the subsurface prism while keeping peephole pit meshes if you want shader holes without the global dirt block.

---

## 10. Source index (quick reference)

| Topic | Path |
|-------|------|
| Mercator / tiles / bbox | `src/domain/geo.ts` |
| Pad kickoff / cut Y helper | `src/domain/padSurface.ts` |
| Trajectory polyline | `src/domain/trajectoryMath.ts` |
| Stitched texture | `src/hooks/useStitchedSatelliteTexture.ts` |
| Ground + peephole shader | `src/components/surface/StitchedGround.tsx` |
| Subsurface box | `src/components/surface/SubsurfaceFormation.tsx` |
| Peephole pit / void meshes | `src/components/surface/PeepholeExcavationVolumes.tsx` |
| Wire ellipsoids | `src/components/anticollision/AnticollisionEllipsoids.tsx` |
| Crossed tori | `src/components/anticollision/AnticollisionCrossedEllipses.tsx` |
| Wellbore + drill string | `src/components/trajectory/WellboreTube.tsx` |
| Station orbs + pulse | `src/components/trajectory/StationMarkers.tsx` |
| Glass portal | `src/components/offsetwell/OffsetWellGlassPortal.tsx` |
| Scene graph + dirt toggle wiring | `src/components/canvas/MainCanvas.tsx` |
| State flags (opacity, peepholes, viz, subsurface dirt) | `src/state/trajectoryStore.ts` |
| Site / survey form UI (dirt checkbox, map opacity) | `src/components/surveys/SurveyPanel.tsx` |
| Nera voice assistant | `src/components/nera/NeraVoiceAssistant.tsx` |
| Command palette | `src/components/nera/CommandPalette.tsx` |
| Speech + intent helpers | `src/components/nera/neraSpeech.ts`, `src/components/nera/neraIntents.ts` |
| Survey panel motion / theme-adjacent CSS | `src/index.css` |

This repo uses **React Three Fiber** and **Zustand**; the tables above map each effect to the math, shader, or UI pattern you can reuse in plain `THREE.WebGLRenderer` + your own loop (and optional separate HTML/CSS shell).
