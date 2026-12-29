import { reactRouter } from '@react-router/dev/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [reactRouter()],
  define: { __SITE_URL__: JSON.stringify(process.env.SITE_URL ?? 'http://localhost:8787') },
  server: { proxy: { '/api': 'http://localhost:8787' } },
  build: { target: 'es2022', assetsInlineLimit: 0 },
})
