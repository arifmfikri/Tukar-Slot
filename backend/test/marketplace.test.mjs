import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demoEmails } from '../dist/auth.js'
import { databaseState, freePort, startApi, testDatabase } from './fixture.mjs'

test('reservasi, otorisasi, keputusan ulang, dan satu histori pengalihan', async t => {
  const database = await testDatabase()
  const port = await freePort()
  const origin = 'http://127.0.0.1:' + port
  let stop
  t.after(async () => {
    await stop?.()
    await database.close()
  })
  stop = await startApi(database.url, port, origin, database.inbox)

  async function post(path, payload, session, options = {}) {
    return fetch(origin + '/api' + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Origin: options.origin ?? origin,
        ...(session && { Cookie: session.cookie }),
        ...(session && !options.noCsrf && { 'X-CSRF-Token': session.csrf }),
      },
      body: JSON.stringify(payload),
    })
  }

  async function login(role) {
    const response = await post('/login', {
      email: demoEmails[role], password: process.env['DEMO_' + role.toUpperCase() + '_PASSWORD'],
    })
    assert.equal(response.status, 200)
    const cookie = response.headers.get('set-cookie')
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /SameSite=Lax/)
    const { csrfToken: csrf } = await response.json()
    return { cookie: cookie.split(';')[0], csrf }
  }

  async function read(path, session) {
    const response = await fetch(origin + '/api' + path, { headers: session ? { Cookie: session.cookie } : {} })
    assert.equal(response.status, 200)
    return response.json()
  }

  async function listingStatus() {
    return (await read('/events'))[0].listings[0].status
  }

  const seller = await login('seller')
  const buyer = await login('buyer')
  const other = await login('organizer')
  assert.equal((await read('/events'))[0].initialSaleSoldOut, true)
  assert.deepEqual((await read('/events'))[0].listings, [])
  const ticketId = (await read('/me', seller)).tickets[0].id
  const offers = '/tickets/' + ticketId + '/listings'
  const price = { priceRupiah: 150000 }
  assert.equal((await post(offers, price, buyer)).status, 404)
  assert.equal((await post(offers, price, seller, { noCsrf: true })).status, 403)
  assert.equal((await post(offers, price, seller, { origin: 'https://other.test' })).status, 403)
  assert.equal((await post(offers, { priceRupiah: -1 }, seller)).status, 400)

  const firstOffers = await Promise.all([post(offers, price, seller), post(offers, price, seller)])
  assert.deepEqual(firstOffers.map(r => r.status).sort(), [200, 201])
  const [a, b] = await Promise.all(firstOffers.map(r => r.json()))
  assert.equal(a.id, b.id)
  assert.equal(await listingStatus(), 'available')
  const requests = '/listings/' + a.id + '/requests'
  assert.equal((await post(requests, {}, seller)).status, 403)

  const attempts = await Promise.all([post(requests, {}, buyer), post(requests, {}, other)])
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409])
  assert.equal((await databaseState(database.url)).pending, 1)
  assert.equal(await listingStatus(), 'pending')
  const first = await attempts.find(r => r.status === 201).json()
  const decide = (id, decision, actor) => post('/requests/' + id + '/decision', { decision }, actor)
  assert.equal((await decide(first.id, 'approved', other)).status, 404)
  assert.equal((await decide(first.id, 'withdrawn', seller)).status, 404)
  assert.equal((await decide(first.id, 'rejected', seller)).status, 200)
  assert.equal(await listingStatus(), 'available')

  const toWithdraw = await post(requests, {}, buyer)
  assert.equal(toWithdraw.status, 201)
  const withdrawal = await toWithdraw.json()
  const repeatedRequest = await post(requests, {}, buyer)
  assert.equal(repeatedRequest.status, 200)
  assert.equal((await repeatedRequest.json()).id, withdrawal.id)
  assert.equal((await decide(withdrawal.id, 'withdrawn', buyer)).status, 200)
  assert.equal(await listingStatus(), 'available')

  const toApprove = await post(requests, {}, buyer)
  assert.equal(toApprove.status, 201)
  const { id } = await toApprove.json()
  assert.equal((await decide(id, 'approved', buyer)).status, 404)
  const approvals = await Promise.all([decide(id, 'approved', seller), decide(id, 'approved', seller)])
  assert.deepEqual(approvals.map(r => r.status), [200, 200])
  assert.deepEqual((await Promise.all(approvals.map(r => r.json()))).map(r => r.changed).sort(), [false, true])
  assert.equal((await decide(id, 'withdrawn', buyer)).status, 409)
  assert.equal((await post(requests, {}, other)).status, 409)
  assert.equal(await listingStatus(), 'transferred')
  assert.deepEqual(await databaseState(database.url), {
    seatCode: 'A-07', holder: demoEmails.buyer, transfers: 1, open: 0, pending: 0,
  })

  const sellerAccount = await read('/me', seller)
  const buyerAccount = await read('/me', buyer)
  assert.equal(sellerAccount.tickets.length, 0)
  assert.equal(sellerAccount.history[0].direction, 'sent')
  assert.equal(buyerAccount.tickets[0].seatCode, 'A-07')
  assert.equal(buyerAccount.history[0].direction, 'received')
  const otherAccount = await read('/me', other)
  assert.ok(otherAccount.requests.every(request => request.id !== id))
  assert.deepEqual(otherAccount.history, [])

  assert.equal((await post('/logout', {}, buyer)).status, 204)
  assert.equal((await fetch(origin + '/api/me', { headers: { Cookie: buyer.cookie } })).status, 401)
})
