import { defineConfig } from 'vite'

const apiPort = process.env.API_PORT ?? '3001'
if (!/^\d{1,5}$/.test(apiPort) || Number(apiPort) < 1 || Number(apiPort) > 65535) {
  throw new Error('API_PORT tidak valid.')
}

export default defineConfig({
  envDir: false,
  server: {
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:' + apiPort },
  },
})
