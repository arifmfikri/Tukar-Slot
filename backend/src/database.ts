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

export function poolFor(connectionString: string, max = 3) {
  return new pg.Pool({
    connectionString,
    max,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 5_000,
    enableChannelBinding: true,
  })
}
