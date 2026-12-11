import pg from 'pg'

export function databaseUrl(raw: string | undefined, access: 'pooled' | 'direct', neonRequired = false) {
  let url: URL
  try {
    if (!raw) throw new Error()
    url = new URL(raw)
  } catch {
    throw new Error('URL PostgreSQL belum tersedia atau formatnya salah.')
  }
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !url.pathname.slice(1)) {
    throw new Error('URL PostgreSQL harus menentukan database.')
  }

  if (url.hostname.endsWith('.neon.tech')) {
    const pooled = url.hostname.split('.')[0].endsWith('-pooler')
    if (pooled !== (access === 'pooled')) {
      throw new Error(access === 'pooled' ? 'Gunakan URL Neon pooled untuk runtime.' : 'Gunakan URL Neon direct untuk migrasi.')
    }
    for (const name of ['sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat', 'ssl']) {
      url.searchParams.delete(name)
    }
    url.searchParams.set('sslmode', 'verify-full')
  } else if (neonRequired) {
    throw new Error('Target ini membutuhkan URL Neon.')
  }
  return url.href
}

export function previewDatabaseName(connectionString: string, env = process.env) {
  const url = new URL(connectionString)
  const host = url.hostname.replace(/-pooler(?=\.)/, '')
  const name = url.pathname.slice(1)
  if (!host.endsWith('.neon.tech') || host !== env.PREVIEW_DATABASE_HOST ||
      !/^[a-z][a-z0-9_]*_preview$/.test(name) || name !== env.PREVIEW_DATABASE_NAME ||
      ['host', 'port', 'database', 'dbname', 'options'].some(key => url.searchParams.has(key))) {
    throw new Error('URL database tidak cocok dengan endpoint dan nama database Neon preview yang diperiksa.')
  }
  return name
}

export function poolFor(connectionString: string, max = 3) {
  return new pg.Pool({
    connectionString,
    max,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 5_000,
    enableChannelBinding: true,
  })
}
