import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const BACKEND_HTTP = 'http://127.0.0.1:8787'
const BACKEND_WS = 'ws://127.0.0.1:8787'

// In development the Vite server proxies API and stream requests to the
// HELIOS backend on :8787, so the browser talks to one origin.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: BACKEND_HTTP,
        changeOrigin: true,
      },
      '/ws': {
        target: BACKEND_WS,
        ws: true,
      },
    },
  },
})
