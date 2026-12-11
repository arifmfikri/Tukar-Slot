import { databaseUrl, previewDatabaseName } from './database.js'

export function appConfig(env = process.env) {
  let origin: URL
  try {
    origin = new URL(env.APP_ORIGIN ?? '')
  } catch {
    throw new Error('APP_ORIGIN wajib berisi origin aplikasi.')
  }
  const vercel = env.VERCEL === '1'
  const stage = env.APP_STAGE ?? (env.NODE_ENV === 'production' ? 'production' : 'development')
  if (!['test', 'development', 'preview', 'production'].includes(stage)) {
    throw new Error('APP_STAGE tidak valid.')
  }
  const secure = origin.protocol === 'https:'
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
  if (origin.origin !== env.APP_ORIGIN || (!secure && (origin.protocol !== 'http:' || !loopback ||
      vercel || stage === 'preview' || stage === 'production' || env.NODE_ENV === 'production'))) {
    throw new Error('APP_ORIGIN harus origin HTTP loopback atau HTTPS.')
  }
  const poolMax = Number(env.DATABASE_POOL_MAX ?? '3')
  if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 10) {
    throw new Error('DATABASE_POOL_MAX harus dari 1 sampai 10.')
  }
  const connectionString = databaseUrl(env.DATABASE_URL, 'pooled', vercel || stage === 'preview' || stage === 'production')
  if (stage === 'preview') previewDatabaseName(connectionString, env)
  return { origin, vercel, stage, secure, poolMax, connectionString }
}
