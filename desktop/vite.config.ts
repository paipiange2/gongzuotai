import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import manifest from './package.json'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  define: { __APP_VERSION__: JSON.stringify(manifest.version) },
  plugins: [react()],
  build: { outDir: 'dist/renderer', emptyOutDir: true },
})
