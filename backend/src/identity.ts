import type { Pool, PoolClient } from 'pg'
import { randomToken, tokenHash } from './auth.js'
import { transact } from './marketplace.js'

export type Purpose = 'verify' | 'reset'
export type TokenState = 'valid' | 'expired' | 'used' | 'invalid'
export type User = { id: number; email: string; displayName: string; emailVerified: boolean; role: 'participant' | 'organizer' }
export type Session = { user: User; csrfToken: string }

const userFields = `u.id, u.email, u.display_name AS "displayName",
  (u.email_verified_at IS NOT NULL) AS "emailVerified", u.role`

export async function findLogin(pool: Pool, email: string) {
  const result = await pool.query<{ id: number; passwordHash: string }>(
    'SELECT id, password_hash AS "passwordHash" FROM users WHERE email = $1', [email],
  )
  return result.rows[0]
}

export const sessionAge = 12 * 60 * 60 * 1000

export function rotateSession(pool: Pool, id: number, passwordHash: string, previous?: string) {
  return transact(pool, async client => {
    const { rows: [user] } = await client.query<User>(
      `SELECT ${userFields} FROM users u WHERE u.id = $1 AND u.password_hash = $2 FOR UPDATE`,
      [id, passwordHash],
    )
    if (!user) return undefined
    const token = randomToken()
    const csrfToken = randomToken()
    if (previous) await client.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(previous)])
    await client.query(
      `DELETE FROM sessions WHERE token_hash IN (
        SELECT token_hash FROM sessions WHERE expires_at <= now() LIMIT 100
      )`,
    )
    await client.query(
      `INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at)
        VALUES ($1, $2, $3, now() + $4 * interval '1 millisecond')`,
      [tokenHash(token), user.id, csrfToken, sessionAge],
    )
    return { token, session: { user, csrfToken } }
  })
}

export async function readSession(pool: Pool, token: string): Promise<Session | null> {
  const { rows: [record] } = await pool.query<User & { csrfToken: string }>(
    `SELECT ${userFields}, s.csrf_token AS "csrfToken"
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`, [tokenHash(token)],
  )
  if (!record) return null
  const { csrfToken, ...user } = record
  return { user, csrfToken }
}

async function createToken(client: PoolClient, userId: number, purpose: Purpose) {
  const token = randomToken()
  await client.query(
    `UPDATE account_tokens SET revoked_at = now()
      WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL AND revoked_at IS NULL`,
    [userId, purpose],
  )
  await client.query(
    `INSERT INTO account_tokens(token_hash, user_id, purpose, expires_at)
      VALUES ($1, $2, $3, now() + $4 * interval '1 minute')`,
    [tokenHash(token), userId, purpose, purpose === 'verify' ? 24 * 60 : 30],
  )
  return token
}

export function register(pool: Pool, email: string, name: string, passwordHash: string) {
  return transact(pool, async client => {
    const { rows: [user] } = await client.query<{ id: number }>(
      `INSERT INTO users (email, display_name, password_hash) VALUES ($1, $2, $3)
        ON CONFLICT (email) DO NOTHING RETURNING id`, [email, name, passwordHash],
    )
    return user ? createToken(client, user.id, 'verify') : undefined
  })
}

export function issueToken(pool: Pool, email: string, purpose: Purpose) {
  return transact(pool, async client => {
    const { rows: [user] } = await client.query<{ id: number }>(
      `SELECT id FROM users WHERE email = $1 AND ($2 = 'reset' OR email_verified_at IS NULL) FOR UPDATE`,
      [email, purpose],
    )
    return user ? createToken(client, user.id, purpose) : undefined
  })
}

const tokenStateQuery = `SELECT CASE
  WHEN consumed_at IS NOT NULL THEN 'used'
  WHEN revoked_at IS NOT NULL THEN 'invalid'
  WHEN expires_at <= clock_timestamp() THEN 'expired'
  ELSE 'valid' END AS state
  FROM account_tokens WHERE token_hash = $1 AND purpose = $2`

export async function inspectToken(database: Pool | PoolClient, hash: string, purpose: Purpose): Promise<TokenState> {
  const { rows: [row] } = await database.query<{ state: TokenState }>(tokenStateQuery, [hash, purpose])
  return row?.state ?? 'invalid'
}

export function consumeToken(pool: Pool, hash: string, purpose: Purpose, passwordHash?: string) {
  return transact(pool, async client => {
    const { rows: [account] } = await client.query<{ user_id: number }>(
      'SELECT user_id FROM account_tokens WHERE token_hash = $1 AND purpose = $2', [hash, purpose],
    )
    if (!account) return 'invalid'
    const owner = await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [account.user_id])
    if (!owner.rowCount) return 'invalid'
    const used = await client.query(
      `UPDATE account_tokens SET consumed_at = now() WHERE token_hash = $1 AND purpose = $2
        AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > clock_timestamp()`,
      [hash, purpose],
    )
    if (!used.rowCount) return inspectToken(client, hash, purpose)

    if (purpose === 'reset') {
      await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, account.user_id])
      await client.query('DELETE FROM sessions WHERE user_id = $1', [account.user_id])
    } else {
      await client.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [account.user_id])
    }
    return 'consumed'
  })
}
