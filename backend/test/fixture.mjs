import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import pg from 'pg'
import { databaseUrl } from '../dist/database.js'

const run = promisify(execFile)
const backend = fileURLToPath(new URL('../', import.meta.url))

export async function freePort() {
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const { port } = socket.address()
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()))
  return port
}

export async function testDatabase({ legacyR1 = false } = {}) {
  const direct = new URL(databaseUrl(process.env.TEST_DATABASE_URL_UNPOOLED, 'direct'))
  const runtime = new URL(databaseUrl(process.env.TEST_DATABASE_URL, 'pooled'))
  assert.equal(runtime.hostname.replace(/-pooler(?=\.)/, ''), direct.hostname)
  assert.equal(runtime.pathname, direct.pathname)
  const admin = new pg.Pool({ connectionString: direct.href, enableChannelBinding: true })
  const name = 'routes_' + randomBytes(8).toString('hex') + '_test'
  const inbox = await mkdtemp(join(tmpdir(), 'tukarslot-mail-'))
  let created = false
  const close = async () => {
    try {
      if (created) await admin.query('DROP DATABASE ' + name + ' WITH (FORCE)')
    } finally {
      await admin.end()
      await rm(inbox, { recursive: true, force: true })
    }
  }
  try {
    const { rows: [current] } = await admin.query('SELECT current_database() AS name')
    assert.match(current.name, /_test$/, 'Gunakan database khusus tes.')
    await admin.query('CREATE DATABASE ' + name)
    created = true
    direct.pathname = runtime.pathname = '/' + name
    const env = { ...process.env, APP_STAGE: 'test',
      TEST_DATABASE_URL: runtime.href, TEST_DATABASE_URL_UNPOOLED: direct.href }
    const migrate = () => run(process.execPath, ['dist/setup.js', 'migrate', '--test'], { cwd: backend, env })
    if (legacyR1) {
      const baseline = new pg.Pool({ connectionString: direct.href, enableChannelBinding: true })
      try {
        await baseline.query('CREATE TABLE schema_migrations (name text PRIMARY KEY)')
        for (const file of ['001_marketplace.sql', '002_account_lifecycle.sql']) {
          await baseline.query(await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8'))
          await baseline.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file])
        }
      } finally {
        await baseline.end()
      }
    } else {
      await migrate()
      await run(process.execPath, ['dist/setup.js', 'seed', '--test'], { cwd: backend, env })
    }
    return { url: runtime.href, direct: direct.href, inbox, migrate, close }
  } catch (error) {
    await close()
    throw error
  }
}

export async function inboxMessages(inbox, recipient) {
  const records = await Promise.all((await readdir(inbox)).filter(file => file.endsWith('.json')).map(async file => {
    const path = join(inbox, file)
    return { ...JSON.parse(await readFile(path, 'utf8')), time: (await stat(path)).mtimeMs }
  }))
  return records.filter(record => record.to === recipient).sort((a, b) => b.time - a.time)
}

export function emailLink(message) {
  const link = message?.text.split('\n').at(-1)
  if (!link || !link.includes('#token=')) throw new Error('Tautan email tes tidak ditemukan.')
  return new URL(link)
}

export async function startNode(args, cwd, env, health) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', 'inherit'] })
  const ended = once(child, 'exit')
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await ended
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) break
    try {
      if ((await fetch(health, { signal: AbortSignal.timeout(500) })).ok) return stop
    } catch {
      // Proses bisa belum menerima koneksi.
    }
    await pause(100)
  }
  await stop()
  throw new Error('Layanan tes belum siap: ' + health)
}

export function startApi(database, port, origin, inbox) {
  return startNode(['dist/local.js'], backend, {
    DATABASE_URL: database, PORT: String(port), APP_ORIGIN: origin,
    APP_STAGE: 'test', MAIL_TRANSPORT: inbox ? 'inbox' : 'disabled', MAIL_INBOX_DIR: inbox ?? '',
  },
    'http://127.0.0.1:' + port + '/api/health')
}

export async function databaseState(url) {
  const pool = new pg.Pool({ connectionString: url, enableChannelBinding: true })
  try {
    const { rows: [state] } = await pool.query(`
      SELECT t.seat_code AS "seatCode", u.email AS holder,
        (SELECT count(*)::int FROM ticket_transfers WHERE ticket_id = t.id) AS transfers,
        (SELECT count(*)::int FROM listings WHERE ticket_id = t.id AND transferred_at IS NULL) AS open,
        (SELECT count(*)::int FROM transfer_requests r JOIN listings l ON l.id = r.listing_id
          WHERE l.ticket_id = t.id AND r.status = 'pending') AS pending
      FROM tickets t JOIN users u ON u.id = t.owner_id
      JOIN events e ON e.id = t.event_id WHERE e.slug = 'pendar-malam' AND t.seat_code = 'A-07'`)
    return state
  } finally {
    await pool.end()
  }
}

export async function issuedTicketState(url, slug) {
  const pool = new pg.Pool({ connectionString: url, enableChannelBinding: true })
  try {
    const { rows } = await pool.query(`
      SELECT e.status, t.seat_code AS "seatCode", u.email AS holder, l.price_rupiah AS "priceRupiah"
      FROM events e JOIN tickets t ON t.event_id = e.id JOIN users u ON u.id = t.owner_id
      LEFT JOIN listings l ON l.ticket_id = t.id AND l.transferred_at IS NULL WHERE e.slug = $1`, [slug])
    return rows
  } finally {
    await pool.end()
  }
}
