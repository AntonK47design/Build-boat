import { defineConfig } from 'vite'
import playgamaBridge from '@playgama/bridge/vite'
import wasm from 'vite-plugin-wasm'

export default defineConfig({
  base: './',
  // wasm(): Rapier ships as a real .wasm file (streamed + compiled while downloading, ~30 % smaller than the base64 'compat' build)
  plugins: [playgamaBridge({ mode: 'local' }), wasm()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
  },
})
