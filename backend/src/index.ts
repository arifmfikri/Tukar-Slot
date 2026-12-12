import express, { type ErrorRequestHandler, type RequestHandler, type Response } from 'express'
import { attachDatabasePool } from '@vercel/functions'
import { equalToken, tokenHash } from './auth.js'
import { appConfig } from './config.js'
import { poolFor } from './database.js'
import { readSession, type Session } from './identity.js'
import { listTicket, MarketplaceError, requestTransfer, resolveTransfer } from './marketplace.js'
import { createEvent, eventInput, issueTicket, ownEvent, ownEvents, publishEvent, ticketInput,
  updateDraft } from './organizer.js'
import { catalog, myAccount } from './queries.js'
import { authRoutes } from './routes-auth.js'

const config = appConfig()
const pool = poolFor(config.connectionString, config.poolMax)
pool.on('error', () => console.error('Koneksi PostgreSQL terputus.'))
if (config.vercel) attachDatabasePool(pool)

const app = express()
app.disable('x-powered-by')
const api = express.Router()
const auth = authRoutes(pool, config)

function sessionOf(res: Response): Session {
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
  res.set({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  })
  if (req.method === 'POST' && (req.get('origin') !== config.origin.origin || !req.is('application/json'))) {
    throw new MarketplaceError(403, 'Asal permintaan tidak diizinkan.')
  }
  next()
})
api.use(express.json({ limit: '8kb' }))

api.get('/health', async (_req, res) => {
  const ready = await pool.query("SELECT 1 FROM schema_migrations WHERE name = '003_organizer_dashboard.sql'")
  res.status(ready.rowCount ? 200 : 503).json({ status: ready.rowCount ? 'ok' : 'migration-required' })
})
api.get('/events', async (_req, res) => res.json((await pool.query(catalog)).rows))
api.use(auth.router)

const signedIn: RequestHandler = async (req, res, next) => {
  const token = auth.sessionToken(req)
  const current = token ? await readSession(pool, token) : null
  if (!current) throw new MarketplaceError(401, 'Masuk untuk melanjutkan.')
  if (req.method === 'POST' && !equalToken(req.get('x-csrf-token'), current.csrfToken)) {
    throw new MarketplaceError(403, 'Sesi tidak cocok. Muat ulang halaman.')
  }
  res.locals.session = current
  next()
}

const verified: RequestHandler = (_req, res, next) => {
  if (!sessionOf(res).user.emailVerified) throw new MarketplaceError(403, 'Verifikasi email untuk melanjutkan.')
  next()
}

const organizer: RequestHandler = (_req, res, next) => {
  if (sessionOf(res).user.role !== 'organizer') {
    throw new MarketplaceError(403, 'Halaman ini khusus penyelenggara.')
  }
  next()
}

api.use('/organizer', signedIn, organizer)
api.get('/organizer/events', async (_req, res) => {
  res.json(await ownEvents(pool, sessionOf(res).user.id))
})
api.get('/organizer/events/:id', async (req, res) => {
  res.json(await ownEvent(pool, sessionOf(res).user.id, readId(req.params.id)))
})
api.post('/organizer/events', verified, async (req, res) => {
  res.status(201).json(await createEvent(pool, sessionOf(res).user.id, eventInput(req.body)))
})
api.post('/organizer/events/:id/draft', verified, async (req, res) => {
  res.json(await updateDraft(pool, sessionOf(res).user.id, readId(req.params.id), eventInput(req.body)))
})
api.post('/organizer/events/:id/publish', verified, async (req, res) => {
  res.json(await publishEvent(pool, sessionOf(res).user.id, readId(req.params.id)))
})
api.post('/organizer/events/:id/tickets', verified, async (req, res) => {
  res.status(201).json(await issueTicket(pool, sessionOf(res).user.id, readId(req.params.id), ticketInput(req.body)))
})

api.post('/logout', signedIn, async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(auth.sessionToken(req)!)])
  res.clearCookie(auth.cookieName, auth.cookie).status(204).end()
})
api.get('/me', signedIn, async (_req, res) => {
  const result = await pool.query(myAccount, [sessionOf(res).user.id])
  res.json(result.rows[0])
})
api.post('/tickets/:id/listings', signedIn, verified, async (req, res) => {
  const price = req.body?.priceRupiah
  if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) {
    throw new MarketplaceError(400, 'Masukkan harga dalam rupiah bulat dari Rp0 hingga Rp100.000.000.')
  }
  const listing = await listTicket(pool, sessionOf(res).user.id, readId(req.params.id), price)
  res.status(listing.created ? 201 : 200).json(listing)
})
api.post('/listings/:id/requests', signedIn, verified, async (req, res) => {
  const request = await requestTransfer(pool, sessionOf(res).user.id, readId(req.params.id))
  res.status(request.created ? 201 : 200).json(request)
})
api.post('/requests/:id/decision', signedIn, verified, async (req, res) => {
  const { decision } = req.body ?? {}
  if (decision !== 'approved' && decision !== 'rejected' && decision !== 'withdrawn') {
    throw new MarketplaceError(400, 'Keputusan tidak valid.')
  }
  res.json(await resolveTransfer(pool, sessionOf(res).user.id, readId(req.params.id), decision))
})
api.use((_req, res) => res.status(404).json({ error: 'Rute API tidak ditemukan.' }))

const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof MarketplaceError) {
    res.status(error.status).json({ error: error.message })
  } else if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
    res.status(error.status).json({ error: 'Isi permintaan tidak valid.' })
  } else {
    const transient = ['ECONNREFUSED', 'ETIMEDOUT', '57P01', '42P01'].includes(error.code)
    console.error(transient ? 'PostgreSQL belum siap.' : 'Permintaan API gagal.')
    res.status(transient ? 503 : 500).json({ error: 'Server belum dapat memproses permintaan.' })
  }
}

app.use('/api', api, handleError)
export default app
