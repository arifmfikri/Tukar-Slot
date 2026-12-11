import assert from 'node:assert/strict'
import { test } from 'node:test'
import pg from 'pg'
import { demoEmails, tokenHash } from '../dist/auth.js'
import { emailLink, freePort, inboxMessages, startApi, testDatabase } from './fixture.mjs'

const email = 'fixture.auth@tukarslot.test'
const firstPassword = 'KataSandi-Rute-Awal-01!'
const nextPassword = 'KataSandi-Rute-Baru-02!'

async function services(t, originOverride) {
  const db = await testDatabase()
  const stops = []
  t.after(async () => {
    await Promise.allSettled(stops.map(stop => stop()))
    await db.close()
  })
  async function start() {
    const port = await freePort()
    const addr = 'http://127.0.0.1:' + port
    const origin = originOverride ?? addr
    stops.push(await startApi(db.url, port, origin, db.inbox))
    return {
      origin,
      post: (path, data, session, options = {}) => fetch(addr + '/api' + path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', Origin: options.origin ?? origin,
          ...(session && { Cookie: session.cookie, 'X-CSRF-Token': session.csrf }),
        },
        body: JSON.stringify(data),
      }),
      get: (path, session) => fetch(addr + '/api' + path,
        session ? { headers: { Cookie: session.cookie } } : undefined),
    }
  }
  return { db, start, clean: cleanup => stops.push(cleanup) }
}

async function signIn(instance, email, password, previous, status = 200) {
  const response = await instance.post('/login', { email, password }, previous)
  assert.equal(response.status, status)
  if (status !== 200) return
  const cookie = response.headers.get('set-cookie')
  const body = await response.json()
  return { header: cookie, cookie: cookie.split(';')[0], csrf: body.csrfToken, user: body.user }
}

test('registrasi, verifikasi, reset sekali pakai, dan pencabutan sesi', async t => {
  const { db, start, clean } = await services(t)
  const api = await start()
  const pool = new pg.Pool({ connectionString: db.direct, enableChannelBinding: true })
  clean(() => pool.end())
  const registration = { displayName: 'Peserta Sintetis', email, password: firstPassword }
  assert.equal((await api.post('/register', registration, undefined, { origin: 'https://unrelated.test' })).status, 403)
  const response = await api.post('/register', registration)
  assert.equal(response.status, 202)
  assert.deepEqual(await response.json(), { status: 'accepted' })
  const verification = emailLink((await inboxMessages(db.inbox, email))[0])
  assert.equal(verification.origin, api.origin)
  assert.equal(verification.pathname, '/verifikasi-email')
  assert.equal(verification.search, '')
  const verify = new URLSearchParams(verification.hash.slice(1)).get('token')

  const unverified = await signIn(api, email, firstPassword)
  assert.equal(unverified.user.emailVerified, false)
  const withoutVerification = await api.post('/listings/1/requests', {}, unverified)
  assert.equal(withoutVerification.status, 403)
  assert.match((await withoutVerification.json()).error, /Verifikasi/)
  assert.deepEqual(await (await api.post('/email/verify/status', { token: verify })).json(), { state: 'valid' })
  assert.equal((await api.post('/email/verify', { token: verify })).status, 200)
  assert.equal((await api.post('/email/verify', { token: verify })).status, 409)
  assert.equal((await (await api.get('/session', unverified)).json()).user.emailVerified, true)
  assert.equal((await api.post('/email/resend', { email })).status, 202)
  assert.equal((await inboxMessages(db.inbox, email)).length, 1)

  const rotated = await signIn(api, email, firstPassword, unverified)
  assert.ok(rotated.cookie !== unverified.cookie)
  const active = await pool.query(
    'SELECT extract(epoch FROM expires_at - now())::int AS seconds FROM sessions WHERE token_hash = $1',
    [tokenHash(rotated.cookie.slice(rotated.cookie.indexOf('=') + 1))],
  )
  assert.ok(active.rows[0].seconds > 43190 && active.rows[0].seconds <= 43200)
  assert.equal(await (await api.get('/session', unverified)).json(), null)
  const independent = await signIn(api, email, firstPassword)
  const headers = (await api.get('/session', rotated)).headers
  assert.equal(headers.get('cache-control'), 'private, no-store')
  assert.equal(headers.get('referrer-policy'), 'no-referrer')
  assert.match(rotated.header, /HttpOnly/)
  assert.match(rotated.header, /SameSite=Lax/)
  assert.doesNotMatch(rotated.header, /Domain=/i)

  async function timedRequest(address) {
    const start = performance.now()
    const response = await api.post('/password/forgot', { email: address })
    return { status: response.status, body: await response.json(), time: performance.now() - start }
  }
  const [known, unknown] = await Promise.all([timedRequest(email), timedRequest('tidak-ada@tukarslot.test')])
  assert.deepEqual([known.status, known.body], [202, { status: 'accepted' }])
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body])
  assert.ok(known.time >= 300 && unknown.time >= 300 && Math.abs(known.time - unknown.time) < 350)

  const firstLink = emailLink((await inboxMessages(db.inbox, email))[0])
  assert.equal(firstLink.pathname, '/reset-kata-sandi')
  assert.equal(firstLink.search, '')
  const expiredToken = new URLSearchParams(firstLink.hash.slice(1)).get('token')
  const evidence = await pool.query(
    `SELECT token_hash, extract(epoch FROM expires_at - now())::int AS seconds FROM account_tokens
      WHERE token_hash = $1`, [tokenHash(expiredToken)],
  )
  assert.equal(evidence.rowCount, 1)
  assert.ok(evidence.rows[0].seconds > 1740 && evidence.rows[0].seconds <= 1800)
  await pool.query("UPDATE account_tokens SET expires_at = now() - interval '1 second' WHERE token_hash = $1",
    [tokenHash(expiredToken)])
  assert.deepEqual(await (await api.post('/password/reset/status', { token: expiredToken })).json(), { state: 'expired' })
  assert.equal((await api.post('/password/reset', { token: expiredToken, password: nextPassword })).status, 409)

  assert.equal((await timedRequest(email)).status, 202)
  const resetLink = emailLink((await inboxMessages(db.inbox, email))[0])
  const token = new URLSearchParams(resetLink.hash.slice(1)).get('token')
  assert.deepEqual(await (await api.post('/password/reset/status', { token })).json(), { state: 'valid' })
  const payload = { token, password: nextPassword }
  const resets = await Promise.all([api.post('/password/reset', payload), api.post('/password/reset', payload)])
  assert.deepEqual(resets.map(result => result.status).sort(), [200, 409])
  assert.deepEqual(await (await api.post('/password/reset/status', { token })).json(), { state: 'used' })
  assert.equal((await api.get('/me', rotated)).status, 401)
  assert.equal((await api.get('/me', independent)).status, 401)
  await signIn(api, email, firstPassword, undefined, 401)
  await signIn(api, email, nextPassword)

  assert.equal((await timedRequest(email)).status, 202)
  const count = (await inboxMessages(db.inbox, email)).length
  assert.equal(count, 4)
  assert.equal((await timedRequest(email)).status, 202)
  assert.equal((await inboxMessages(db.inbox, email)).length, count)
})

test('pembatasan IP bertahan di dua instance API', async t => {
  const { start } = await services(t)
  const first = await start()
  const second = await start()
  const requests = await Promise.all(Array.from({ length: 22 }, (_, i) =>
    (i % 2 ? first : second).post('/password/forgot', { email: 'email' + i + '@tukarslot.test' })))
  assert.equal(requests.filter(result => result.status === 202).length, 20)
  assert.equal(requests.filter(result => result.status === 429).length, 2)
  assert.ok(requests.filter(result => result.status === 429).every(result => Number(result.headers.get('retry-after')) > 0))
})

test('origin HTTPS mengeluarkan cookie Secure host-only', async t => {
  const { start } = await services(t, 'https://preview.tukarslot.test')
  const api = await start()
  const session = await signIn(api, demoEmails.seller, process.env.DEMO_SELLER_PASSWORD)
  assert.match(session.header, /^__Host-tukarslot_session=/)
  assert.match(session.header, /; Secure/)
  assert.match(session.header, /; Path=\//)
  assert.doesNotMatch(session.header, /Domain=/i)
})
