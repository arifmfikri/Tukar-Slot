import { randomInt } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { waitUntil } from '@vercel/functions'
import { Router, type Request } from 'express'
import type { Pool } from 'pg'
import { acceptablePassword, dummyPassword, hashPassword, isToken, normalizeEmail, tokenHash, verifyPassword } from './auth.js'
import type { appConfig } from './config.js'
import { consumeToken, findLogin, inspectToken, issueToken, readSession, register, rotateSession,
  sessionAge, type Purpose } from './identity.js'
import { accountMail, createMailer } from './mail.js'
import { MarketplaceError } from './marketplace.js'
import { limitIp, pruneAuthRows, rateLimit } from './throttle.js'

const loginFailure = 'Email atau kata sandi salah.'
const invalidPassword = 'Gunakan kata sandi 12 karakter atau lebih, maksimal 128 byte.'

export function authRoutes(pool: Pool, config: ReturnType<typeof appConfig>) {
  const router = Router()
  const local = !config.secure && !config.vercel && ['development', 'test'].includes(config.stage)
  const mailer = createMailer(local)
  const cookieName = config.secure ? '__Host-tukarslot_session' : 'tukarslot_routes_session'
  const cookie = { httpOnly: true, sameSite: 'lax' as const, secure: config.secure, path: '/' }

  function sessionToken(req: Request) {
    const candidate = req.headers.cookie?.split(/;\s*/).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
    return isToken(candidate) ? candidate : undefined
  }

  function requireMailer() {
    if (!mailer) throw new MarketplaceError(503, 'Pengiriman email belum aktif. Anda tetap bisa masuk dengan akun yang sudah aktif.')
    return mailer
  }

  async function send(to: string, purpose: Purpose, token: string | undefined) {
    if (!token) return
    const sendMail = requireMailer()
    const delivery = sendMail(accountMail(config.origin, to, purpose, token)).catch(() => {
      console.error('Pengiriman email akun gagal.', purpose)
    })
    if (config.vercel) waitUntil(delivery)
    else await delivery
  }

  router.get('/auth/capabilities', (_req, res) => {
    res.json({ emailDelivery: Boolean(mailer) })
  })

  router.get('/session', async (req, res) => {
    const token = sessionToken(req)
    res.json(token ? await readSession(pool, token) : null)
  })

  router.post('/login', async (req, res) => {
    await limitIp(pool, req, res, config.vercel, 'login', 30)
    const email = normalizeEmail(req.body?.email)
    const password: unknown = req.body?.password
    if (!email || !acceptablePassword(password)) throw new MarketplaceError(400, 'Periksa email dan kata sandi.')
    const addressRate = await rateLimit(pool, 'login:email', email, 10)
    if (!addressRate.allowed) {
      res.set('Retry-After', String(addressRate.retry))
      throw new MarketplaceError(429, 'Terlalu banyak percobaan. Coba lagi nanti.')
    }
    const record = await findLogin(pool, email)
    if (!await verifyPassword(password, record?.passwordHash ?? dummyPassword) || !record) {
      throw new MarketplaceError(401, loginFailure)
    }
    const rotated = await rotateSession(pool, record.id, record.passwordHash, sessionToken(req))
    if (!rotated) throw new MarketplaceError(401, loginFailure)
    res.cookie(cookieName, rotated.token, { ...cookie, maxAge: sessionAge })
    res.json(rotated.session)
  })

  router.post('/register', async (req, res) => {
    requireMailer()
    await limitIp(pool, req, res, config.vercel, 'register', 12)
    const email = normalizeEmail(req.body?.email)
    const name = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : ''
    const password: unknown = req.body?.password
    if (!email) throw new MarketplaceError(400, 'Masukkan alamat email yang valid.')
    if (!name || Array.from(name).length > 100 || /[\u0000-\u001f\u007f]/.test(name)) {
      throw new MarketplaceError(400, 'Masukkan nama yang terdiri dari 1–100 karakter.')
    }
    if (!acceptablePassword(password)) throw new MarketplaceError(400, invalidPassword)
    const rate = await rateLimit(pool, 'register:email', email, 3)
    if (rate.allowed) await send(email, 'verify', await register(pool, email, name, await hashPassword(password)))
    res.status(202).json({ status: 'accepted' })
  })

  for (const { route, purpose } of [
    { route: '/password/forgot', purpose: 'reset' },
    { route: '/email/resend', purpose: 'verify' },
  ] as const) {
    router.post(route, async (req, res) => {
      const started = performance.now()
      requireMailer()
      await limitIp(pool, req, res, config.vercel, purpose + ':mail', 20)
      const email = normalizeEmail(req.body?.email)
      if (!email) throw new MarketplaceError(400, 'Masukkan alamat email yang valid.')
      const rate = await rateLimit(pool, purpose + ':mail:email', email, 3)
      if (rate.allowed) await send(email, purpose, await issueToken(pool, email, purpose))
      await pruneAuthRows(pool)
      const floor = !config.vercel && process.env.MAIL_TRANSPORT === 'resend' ? 3000 : 320
      await pause(Math.max(0, floor + randomInt(41) - (performance.now() - started)))
      res.status(202).json({ status: 'accepted' })
    })
  }

  for (const { route, purpose } of [
    { route: '/password/reset', purpose: 'reset' },
    { route: '/email/verify', purpose: 'verify' },
  ] as const) {
    router.post(route + '/status', async (req, res) => {
      await limitIp(pool, req, res, config.vercel, purpose + ':status', 40)
      const token: unknown = req.body?.token
      res.json({ state: isToken(token) ? await inspectToken(pool, tokenHash(token), purpose) : 'invalid' })
    })

    router.post(route, async (req, res) => {
      await limitIp(pool, req, res, config.vercel, purpose + ':consume', 20)
      const token: unknown = req.body?.token
      if (!isToken(token)) {
        res.status(409).json({ state: 'invalid', error: 'Tautan tidak berlaku.' })
        return
      }
      let passwordHash: string | undefined
      if (purpose === 'reset') {
        const password: unknown = req.body?.password
        if (!acceptablePassword(password)) throw new MarketplaceError(400, invalidPassword)
        const status = await inspectToken(pool, tokenHash(token), purpose)
        if (status !== 'valid') {
          res.status(409).json({ state: status, error: 'Tautan tidak berlaku.' })
          return
        }
        passwordHash = await hashPassword(password)
      }
      const state = await consumeToken(pool, tokenHash(token), purpose, passwordHash)
      if (state === 'consumed') {
        if (purpose === 'reset') res.clearCookie(cookieName, cookie)
        res.json({ state })
        return
      }
      res.status(409).json({ state, error: 'Tautan tidak berlaku.' })
    })
  }

  return { router, sessionToken, cookieName, cookie }
}
