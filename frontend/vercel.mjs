
const rawOrigin = process.env.TUKARSLOT_API_ORIGIN
let backend
try {
  backend = new URL(rawOrigin ?? '')
} catch {
  throw new Error('Set TUKARSLOT_API_ORIGIN ke origin HTTPS proyek backend yang sesuai.')
}
if (backend.origin !== rawOrigin || backend.protocol !== 'https:') {
  throw new Error('TUKARSLOT_API_ORIGIN harus origin HTTPS tanpa path atau garis miring penutup.')
}

export const config = {
  framework: 'vite',
  rewrites: [
    { source: '/api/:path*', destination: backend.origin + '/api/:path*' },
    { source: '/:path((?!(?:api|assets|font-licenses)(?:/|$)|.*\\.[^/]+$).*)', destination: '/index.html' },
  ],
  headers: [
    { source: '/(.*)', headers: [
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
    ] },
  ],
}
