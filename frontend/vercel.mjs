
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

const standardConfig = {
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

// Preview with a separately protected backend resolves the provider token at the routing layer.
const protectedBackend = process.env.TUKARSLOT_PROTECTED_BACKEND === '1'
if (protectedBackend && !backend.hostname.endsWith('.vercel.app')) {
  throw new Error('Akses backend terlindungi memerlukan origin backend .vercel.app.')
}

export const config = protectedBackend ? {
  framework: 'vite',
  routes: [
    {
      src: '^/.*$',
      headers: { 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' },
      continue: true,
    },
    {
      src: '^/api(/.*)?$',
      dest: backend.origin + '/api$1',
      transforms: [{
        type: 'request.headers',
        op: 'set',
        target: { key: 'x-vercel-protection-bypass' },
        args: '$TUKARSLOT_BACKEND_PROTECTION_BYPASS',
        env: ['TUKARSLOT_BACKEND_PROTECTION_BYPASS'],
      }],
    },
    { handle: 'filesystem' },
    {
      src: '^/(?!api(?:/|$)|assets(?:/|$)|font-licenses(?:/|$)|.*[.][^/]+$).*$',
      dest: '/index.html',
    },
  ],
} : standardConfig
