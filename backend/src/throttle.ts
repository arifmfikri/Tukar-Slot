import { randomInt } from 'node:crypto'
import { isIP } from 'node:net'
import type { Request, Response } from 'express'
import type { Pool } from 'pg'
import { tokenHash } from './auth.js'
import { MarketplaceError } from './marketplace.js'

export function requestIp(req: Request, vercel: boolean) {
  const forwarded = vercel ? req.get('x-vercel-forwarded-for')?.trim() : undefined
  const address = forwarded && isIP(forwarded) ? forwarded : req.socket.remoteAddress ?? 'unknown'
  return address.startsWith('::ffff:') ? address.slice(7) : address
}

export async function rateLimit(pool: Pool, scope: string, key: string, maximum: number) {
  const { rows: [row] } = await pool.query<{ attempts: number; retry: number }>(
    `INSERT INTO auth_rate_limits AS limits (bucket, attempts, expires_at)
      VALUES ($1, 1, now() + interval '15 minutes')
      ON CONFLICT (bucket) DO UPDATE SET
        attempts = CASE WHEN limits.expires_at <= now() THEN 1 ELSE LEAST(limits.attempts + 1, $2 + 1) END,
        expires_at = CASE WHEN limits.expires_at <= now() THEN EXCLUDED.expires_at ELSE limits.expires_at END
      RETURNING attempts, GREATEST(1, ceil(extract(epoch FROM expires_at - now())))::int AS retry`,
    [tokenHash(scope + '\\0' + key), maximum],
  )
  return { allowed: row.attempts <= maximum, retry: row.retry }
}

export async function limitIp(pool: Pool, req: Request, res: Response, vercel: boolean, scope: string, max: number) {
  const rate = await rateLimit(pool, scope + ':ip', requestIp(req, vercel), max)
  if (rate.allowed) return
  res.set('Retry-After', String(rate.retry))
  throw new MarketplaceError(429, 'Terlalu banyak percobaan. Coba lagi nanti.')
}

export async function pruneAuthRows(pool: Pool) {
  if (randomInt(128) !== 0) return
  await pool.query(`DELETE FROM auth_rate_limits WHERE bucket IN (
    SELECT bucket FROM auth_rate_limits WHERE expires_at <= now() LIMIT 200
  )`)
  await pool.query(`DELETE FROM account_tokens WHERE token_hash IN (
    SELECT token_hash FROM account_tokens WHERE expires_at <= now() - interval '7 days' LIMIT 200
  )`)
}
