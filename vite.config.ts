import { defineConfig } from 'vite'
import playgamaBridge from '@playgama/bridge/vite'

export default defineConfig({
  base: './',
  plugins: [playgamaBridge({ mode: 'local' })],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
  },
})
