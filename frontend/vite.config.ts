import { defineConfig } from 'vite'

const apiPort = process.env.API_PORT ?? '3003'
if (!/^\d{1,5}$/.test(apiPort) || Number(apiPort) < 1 || Number(apiPort) > 65535) {
  throw new Error('API_PORT tidak valid.')
}

const local = {
  strictPort: true,
  headers: { 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' },
  proxy: { '/api': 'http://127.0.0.1:' + apiPort },
}

export default defineConfig({ envDir: false, server: local, preview: local })
