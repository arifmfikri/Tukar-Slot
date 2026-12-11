import express, { type ErrorRequestHandler, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import pg from 'pg'
import { acceptablePassword, equalToken, hashPassword, randomToken, tokenHash, verifyPassword } from './auth.js'
import { listTicket, MarketplaceError, requestTransfer, resolveTransfer } from './marketplace.js'
import { catalog, myAccount } from './queries.js'

const { APP_ORIGIN, DATABASE_URL = '', NODE_ENV, PORT = '3001' } = process.env
if (!APP_ORIGIN || !DATABASE_URL) throw new Error('APP_ORIGIN dan DATABASE_URL wajib disetel.')
const origin = new URL(APP_ORIGIN)
const secure = origin.protocol === 'https:'
if (APP_ORIGIN !== origin.origin || (!secure && (NODE_ENV === 'production' || origin.protocol !== 'http:'))) {
  throw new Error('APP_ORIGIN harus origin HTTP lokal atau HTTPS. Deployment produksi membutuhkan HTTPS.')
}
const port = Number(PORT)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT API tidak valid.')

const pool = new pg.Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000 })
pool.on('error', () => console.error('Koneksi PostgreSQL terputus.'))
const app = express()
app.disable('x-powered-by')
const api = express.Router()
const cookieName = secure ? '__Host-tukarslot_session' : 'tukarslot_session'
const cookie = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/' }
const sessionAge = 12 * 60 * 60 * 1000
const dummyPassword = await hashPassword(randomToken())

type User = { id: number; displayName: string }
type Session = { user: User; csrfToken: string }

function sessionToken(req: Request) {
  return req.headers.cookie?.split(/;\s*/).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
}

async function session(req: Request): Promise<Session | null> {
  const token = sessionToken(req)
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null
  const { rows: [record] } = await pool.query<User & { csrfToken: string }>(
    `SELECT u.id, u.display_name AS "displayName", s.csrf_token AS "csrfToken"
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash(token)],
  )
  return record ? { user: { id: record.id, displayName: record.displayName }, csrfToken: record.csrfToken } : null
}

function userSession(res: Response): Session {
  return res.locals.session
}

function readId(value: string) {
  const id = Number(value)
  if (!/^\d{1,10}$/.test(value) || id < 1 || id > 2147483647) {
    throw new MarketplaceError(400, 'ID tidak valid.')
  }
  return id
}

api.use((req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  if (req.method === 'POST' && (req.get('origin') !== APP_ORIGIN || !req.is('application/json'))) {
    throw new MarketplaceError(403, 'Asal permintaan tidak diizinkan.')
  }
  next()
})
api.use(express.json({ limit: '8kb' }))

api.get('/health', async (_req, res) => {
  await pool.query('SELECT 1')
  res.json({ status: 'ok' })
})
api.get('/events', async (_req, res) => res.json((await pool.query(catalog)).rows))
api.get('/session', async (req, res) => res.json(await session(req)))

api.post('/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan masuk. Coba lagi nanti.' },
}), async (req, res) => {
  const { email, password } = req.body ?? {}
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || !acceptablePassword(password)) {
    throw new MarketplaceError(400, 'Masukkan email dan kata sandi yang valid.')
  }
  const { rows: [record] } = await pool.query<User & { password_hash: string }>(
    'SELECT id, display_name AS "displayName", password_hash FROM users WHERE email = $1', [normalized],
  )
  if (!await verifyPassword(password, record?.password_hash ?? dummyPassword) || !record) {
    throw new MarketplaceError(401, 'Email atau kata sandi salah.')
  }
  const previous = sessionToken(req)
  const token = randomToken()
  const csrfToken = randomToken()
  await pool.query(
    `WITH cleared AS (
      DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $1
    ) INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ($2, $3, $4, $5)`,
    [previous && /^[A-Za-z0-9_-]{43}$/.test(previous) ? tokenHash(previous) : null,
      tokenHash(token), record.id, csrfToken, new Date(Date.now() + sessionAge)],
  )
  res.cookie(cookieName, token, { ...cookie, maxAge: sessionAge })
  res.json({ user: { id: record.id, displayName: record.displayName }, csrfToken })
})

api.use(async (req, res, next) => {
  const current = await session(req)
  if (!current) throw new MarketplaceError(401, 'Masuk untuk melanjutkan.')
  if (req.method === 'POST' && !equalToken(req.get('x-csrf-token'), current.csrfToken)) {
    throw new MarketplaceError(403, 'Sesi tidak cocok. Muat ulang halaman.')
  }
  res.locals.session = current
  next()
})

api.post('/logout', async (req, res) => {
  const token = sessionToken(req)!
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)])
  res.clearCookie(cookieName, cookie).status(204).end()
})
api.get('/me', async (_req, res) => {
  const result = await pool.query(myAccount, [userSession(res).user.id])
  res.json(result.rows[0])
})
api.post('/tickets/:id/listings', async (req, res) => {
  const price = req.body?.priceRupiah
  if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) {
    throw new MarketplaceError(400, 'Masukkan harga dalam rupiah bulat dari Rp0 hingga Rp100.000.000.')
  }
  const listing = await listTicket(pool, userSession(res).user.id, readId(req.params.id), price)
  res.status(listing.created ? 201 : 200).json(listing)
})
api.post('/listings/:id/requests', async (req, res) => {
  const request = await requestTransfer(pool, userSession(res).user.id, readId(req.params.id))
  res.status(request.created ? 201 : 200).json(request)
})
api.post('/requests/:id/decision', async (req, res) => {
  const { decision } = req.body ?? {}
  if (decision !== 'approved' && decision !== 'rejected' && decision !== 'withdrawn') {
    throw new MarketplaceError(400, 'Keputusan tidak valid.')
  }
  res.json(await resolveTransfer(pool, userSession(res).user.id, readId(req.params.id), decision))
})
api.use((_req, res) => res.status(404).json({ error: 'Rute API tidak ditemukan.' }))

const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof MarketplaceError) {
    res.status(error.status).json({ error: error.message })
  } else if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
    res.status(error.status).json({ error: 'Isi permintaan tidak valid.' })
  } else {
    console.error('Permintaan API gagal.', error.code ?? error.name)
    res.status(500).json({ error: 'Server belum dapat memproses permintaan.' })
  }
}

app.use('/api', api, handleError)
await pool.query('SELECT 1')
app.listen(port, '127.0.0.1', () => console.log('API TukarSlot aktif pada 127.0.0.1:' + port))
