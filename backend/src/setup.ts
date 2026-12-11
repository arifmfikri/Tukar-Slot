import { readdir, readFile } from 'node:fs/promises'
import pg from 'pg'
import { acceptablePassword, demoEmails, hashPassword } from './auth.js'

const mode = process.argv[2]
const target = process.argv[3]
if (!['migrate', 'seed'].includes(mode) || (target && target !== '--test')) {
  throw new Error('Gunakan migrate atau seed, dengan opsi --test jika diperlukan.')
}
const connectionString = target ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL
if (!connectionString) throw new Error('URL database belum disetel.')
const pool = new pg.Pool({ connectionString })
const client = await pool.connect()
try {
  if (target) {
    const { rows: [db] } = await client.query<{ name: string }>('SELECT current_database() AS name')
    if (!db.name.endsWith('_test')) throw new Error('Database pengujian harus berakhiran _test.')
  }
  await client.query('BEGIN')
  await client.query('SELECT pg_advisory_xact_lock(64451903)')
  if (mode === 'migrate') {
    const directory = new URL('../migrations/', import.meta.url)
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)')
    for (const name of (await readdir(directory)).filter(file => /^\d+_.+\.sql$/.test(file)).sort()) {
      const applied = await client.query('SELECT name FROM schema_migrations WHERE name = $1', [name])
      if (applied.rowCount) continue
      await client.query(await readFile(new URL(name, directory), 'utf8'))
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name])
    }
  } else {
    const accounts = [
      { email: demoEmails.seller, name: 'Penjual Demo', password: process.env.DEMO_SELLER_PASSWORD },
      { email: demoEmails.buyer, name: 'Pembeli Demo', password: process.env.DEMO_BUYER_PASSWORD },
      { email: demoEmails.organizer, name: 'Panitia Pendar Malam', password: process.env.DEMO_ORGANIZER_PASSWORD },
    ]
    for (const { email, name, password } of accounts) {
      if (!acceptablePassword(password)) throw new Error('Isi semua kata sandi demo dengan 12–128 byte.')
      await client.query(
        `INSERT INTO users(email, display_name, password_hash) VALUES ($1, $2, $3)
          ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
        [email, name, await hashPassword(password)],
      )
    }
    await client.query(
      `INSERT INTO events (organizer_id, slug, name, city, starts_at, description, initial_sale_sold_out)
        SELECT id, 'pendar-malam', 'Pendar Malam', 'Bandung', '2026-12-19 19:00:00+07',
               'Konser fiktif di Bandung. Lihat tiket ekstra yang ditawarkan penonton.', true
        FROM users WHERE email = $1 ON CONFLICT (slug) DO NOTHING`,
      [demoEmails.organizer],
    )
    await client.query(
      `INSERT INTO tickets (event_id, owner_id, seat_code)
        SELECT e.id, u.id, 'A-07' FROM events e CROSS JOIN users u
        WHERE e.slug = 'pendar-malam' AND u.email = $1 ON CONFLICT (event_id, seat_code) DO NOTHING`,
      [demoEmails.seller],
    )
  }
  await client.query('COMMIT')
  console.log(mode === 'migrate' ? 'Migrasi selesai.' : 'Seed Pendar Malam selesai.')
} catch (error) {
  await client.query('ROLLBACK')
  throw error
} finally {
  client.release()
  await pool.end()
}
