import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/** Same-origin `/tiles/*` → Esri World Imagery (avoids CORS on fetch+blob stitching). */
const tileProxy = {
  '/tiles': {
    target: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/tiles/, ''),
  },
} satisfies NonNullable<import('vite').UserConfig['server']>['proxy']

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy: tileProxy },
  // `vite preview` runs a production build without `import.meta.env.DEV`; proxy must match dev.
  preview: { proxy: tileProxy },
})
