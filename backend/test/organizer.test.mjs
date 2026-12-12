import assert from 'node:assert/strict'
import { test } from 'node:test'
import pg from 'pg'
import { demoEmails } from '../dist/auth.js'
import { databaseState, freePort, startApi, testDatabase } from './fixture.mjs'

test('migrasi skema R1 menjaga Pendar Malam dan histori pengalihan A-07', async t => {
  const database = await testDatabase({ legacyR1: true })
  const pool = new pg.Pool({ connectionString: database.direct, enableChannelBinding: true })
  t.after(async () => {
    await pool.end()
    await database.close()
  })
  const { rows: [organizer, seller, buyer] } = await pool.query(`
    INSERT INTO users(email, display_name, password_hash, email_verified_at)
    VALUES ($1, 'Panitia Demo', 'fixture', now()), ($2, 'Penjual Demo', 'fixture', now()),
      ($3, 'Pembeli Demo', 'fixture', now()) RETURNING id`,
  [demoEmails.organizer, demoEmails.seller, demoEmails.buyer])
  const { rows: [event] } = await pool.query(`
    INSERT INTO events(organizer_id, slug, name, city, starts_at, description, initial_sale_sold_out)
    VALUES ($1, 'pendar-malam', 'Pendar Malam', 'Bandung', '2026-12-19 19:00:00+07', 'Konser fiktif.', true)
    RETURNING id`, [organizer.id])
  const { rows: [ticket] } = await pool.query(
    "INSERT INTO tickets(event_id, owner_id, seat_code) VALUES ($1, $2, 'A-07') RETURNING id", [event.id, buyer.id],
  )
  const { rows: [listing] } = await pool.query(`
    INSERT INTO listings(ticket_id, seller_id, price_rupiah, transferred_at)
    VALUES ($1, $2, 150000, now()) RETURNING id`, [ticket.id, seller.id])
  const { rows: [request] } = await pool.query(`
    INSERT INTO transfer_requests(listing_id, buyer_id, status, resolved_at)
    VALUES ($1, $2, 'approved', now()) RETURNING id`, [listing.id, buyer.id])
  await pool.query(`
    INSERT INTO ticket_transfers(request_id, listing_id, ticket_id, seller_id, buyer_id)
    VALUES ($1, $2, $3, $4, $5)`, [request.id, listing.id, ticket.id, seller.id, buyer.id])

  const baseline = await databaseState(database.url)
  assert.equal(baseline.transfers, 1)
  await database.migrate()
  await database.migrate()
  assert.deepEqual(await databaseState(database.url), baseline)
  assert.deepEqual((await pool.query('SELECT id, organizer_id, status FROM events')).rows,
    [{ id: event.id, organizer_id: organizer.id, status: 'published' }])
  assert.deepEqual((await pool.query('SELECT role FROM users ORDER BY id')).rows.map(row => row.role),
    ['organizer', 'participant', 'participant'])
  assert.equal((await pool.query('SELECT request_id FROM ticket_transfers')).rows[0].request_id, request.id)
})

test('draf, kepemilikan, akun terverifikasi, dan penerbitan kode paralel pada skema baru', async t => {
  const database = await testDatabase()
  const pool = new pg.Pool({ connectionString: database.direct, enableChannelBinding: true })
  const port = await freePort()
  const origin = 'http://127.0.0.1:' + port
  let stop
  t.after(async () => {
    await stop?.()
    await pool.end()
    await database.close()
  })
  stop = await startApi(database.url, port, origin, database.inbox)

  function get(path, who) {
    return fetch(origin + '/api' + path, { headers: who ? { Cookie: who.cookie } : {} })
  }

  function post(path, body, who, withCsrf = true) {
    return fetch(origin + '/api' + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Origin: origin,
        ...(who && { Cookie: who.cookie }),
        ...(who && withCsrf && { 'X-CSRF-Token': who.csrf }),
      },
      body: JSON.stringify(body),
    })
  }

  async function login(account) {
    const response = await post('/login', {
      email: demoEmails[account], password: process.env['DEMO_' + account.toUpperCase() + '_PASSWORD'],
    })
    assert.equal(response.status, 200)
    const { user, csrfToken: csrf } = await response.json()
    return { cookie: response.headers.get('set-cookie').split(';')[0], csrf, user }
  }

  async function catalog() { return (await get('/events')).json() }
  const organizer = await login('organizer')
  const seller = await login('seller')
  const buyer = await login('buyer')
  assert.equal(organizer.user.role, 'organizer')
  assert.equal(buyer.user.role, 'participant')

  const registrationEmail = 'belum-verifikasi@tukarslot.test'
  assert.equal((await post('/register', { email: registrationEmail, displayName: 'Peserta Baru',
    password: 'Sandi-Uji-Peserta-Baru!', role: 'organizer' })).status, 202)
  assert.deepEqual((await pool.query('SELECT role, email_verified_at FROM users WHERE email = $1', [registrationEmail])).rows,
    [{ role: 'participant', email_verified_at: null }])
  await pool.query("UPDATE users SET role = 'organizer' WHERE id = $1", [seller.user.id])

  const base = '/organizer/events'
  const data = { name: 'Senja Uji', city: 'Jakarta', startsAt: '2026-12-21T19:30', description: 'Pertunjukan fiktif.' }
  assert.equal((await get(base)).status, 401)
  assert.equal((await get(base, buyer)).status, 403)
  assert.equal((await post(base, data, buyer)).status, 403)
  assert.equal((await post(base, data, organizer, false)).status, 403)
  assert.equal((await post(base, { ...data, startsAt: '2027-02-29T19:00' }, organizer)).status, 400)
  const created = await post(base, data, organizer)
  assert.equal(created.status, 201)
  const draft = await created.json()
  const own = base + '/' + draft.id
  const issue = own + '/tickets'
  const ticket = { email: demoEmails.buyer, seatCode: 'B-03' }
  assert.equal(draft.status, 'draft')
  assert.equal(draft.startsAt, '2026-12-21T12:30:00.000Z')
  assert.equal((await catalog()).some(event => event.slug === draft.slug), false)
  assert.equal((await post(issue, ticket, organizer)).status, 409)
  assert.deepEqual(await (await get(base, seller)).json(), [])
  assert.equal((await get(own, seller)).status, 404)
  assert.equal((await post(own + '/draft', data, seller)).status, 404)
  assert.equal((await post(own + '/publish', {}, seller)).status, 404)

  const edited = await post(own + '/draft', { ...data, city: 'Bandung' }, organizer)
  assert.equal(edited.status, 200)
  assert.equal((await edited.json()).city, 'Bandung')
  assert.equal((await post(own + '/publish', {}, organizer)).status, 200)
  assert.equal((await catalog()).find(event => event.slug === draft.slug).city, 'Bandung')
  assert.equal((await post(own + '/draft', data, organizer)).status, 409)
  assert.equal((await post(issue, ticket, seller)).status, 404)
  assert.equal((await post(issue, ticket, buyer)).status, 403)
  assert.equal((await post(issue, ticket, organizer, false)).status, 403)
  for (const email of [registrationEmail, 'tidak-ada@tukarslot.test']) {
    const rejected = await post(issue, { ...ticket, email }, organizer)
    assert.equal(rejected.status, 422)
    assert.deepEqual(await rejected.json(), { error: 'Penerima harus memiliki akun dengan email terverifikasi.' })
  }
  assert.equal((await post(issue, { ...ticket, seatCode: 'B--03' }, organizer)).status, 400)

  const attempts = await Promise.all([
    post(issue, { ...ticket, email: ticket.email.toUpperCase(), seatCode: ' b-03 ' }, organizer),
    post(issue, ticket, organizer),
  ])
  assert.deepEqual(attempts.map(response => response.status).sort(), [201, 409])
  assert.deepEqual(await attempts.find(response => response.status === 201).json(), { seatCode: 'B-03' })
  assert.deepEqual((await pool.query('SELECT seat_code, owner_id FROM tickets WHERE event_id = $1', [draft.id])).rows,
    [{ seat_code: 'B-03', owner_id: buyer.user.id }])
  await assert.rejects(pool.query("INSERT INTO tickets(event_id, owner_id, seat_code) VALUES ($1, $2, 'b-03')",
    [draft.id, buyer.user.id]), { code: '23514', constraint: 'canonical_seat_code' })
  const pendar = (await (await get(base, organizer)).json()).find(event => event.slug === 'pendar-malam')
  assert.equal((await post(base + '/' + pendar.id + '/tickets', ticket, organizer)).status, 201)

  const owned = (await (await get('/me', buyer)).json()).tickets.find(item => item.eventName === draft.name)
  assert.equal(owned.seatCode, 'B-03')
  assert.equal((await post('/tickets/' + owned.id + '/listings', { priceRupiah: 150000 }, buyer)).status, 201)
  assert.equal((await catalog()).find(event => event.slug === draft.slug).listings[0].status, 'available')
})
