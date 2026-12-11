import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import pg from 'pg'

const run = promisify(execFile)
const backend = fileURLToPath(new URL('../', import.meta.url))

export async function freePort() {
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const { port } = socket.address()
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()))
  return port
}

export async function testDatabase() {
  const url = new URL(process.env.TEST_DATABASE_URL)
  const admin = new pg.Pool({ connectionString: url.href })
  const schema = 'r1_' + randomBytes(8).toString('hex')
  let created = false
  const close = async () => {
    try {
      if (created) await admin.query('DROP SCHEMA ' + schema + ' CASCADE')
    } finally {
      await admin.end()
    }
  }
  try {
    const { rows: [current] } = await admin.query('SELECT current_database() AS name')
    assert.match(current.name, /_test$/, 'Gunakan database khusus tes.')
    await admin.query('CREATE SCHEMA ' + schema)
    created = true
    url.searchParams.set('options', '-csearch_path=' + schema)
    const env = { ...process.env, TEST_DATABASE_URL: url.href }
    for (const command of ['migrate', 'seed']) {
      await run(process.execPath, ['dist/setup.js', command, '--test'], { cwd: backend, env })
    }
    return { url: url.href, close }
  } catch (error) {
    await close()
    throw error
  }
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

export function startApi(database, port, origin) {
  return startNode(['dist/server.js'], backend, { DATABASE_URL: database, PORT: String(port), APP_ORIGIN: origin },
    'http://127.0.0.1:' + port + '/api/health')
}

export async function databaseState(url) {
  const pool = new pg.Pool({ connectionString: url })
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
