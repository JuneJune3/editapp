import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data: blob:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'"
export default defineConfig({
  plugins: [react(), { name: 'csp', apply: 'build', transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' }] }],
  base: './',
  build: { outDir: 'dist', target: 'chrome130', chunkSizeWarningLimit: 3000 },
  server: { port: 5199, strictPort: true },
})
