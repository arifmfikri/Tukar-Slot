import { readdir, readFile } from 'node:fs/promises'
import { databaseUrl, poolFor } from './database.js'
import { acceptablePassword, demoEmails, hashPassword } from './auth.js'

const mode = process.argv[2]
const target = process.argv[3]
if (!['migrate', 'seed'].includes(mode) || (target && target !== '--test')) {
  throw new Error('Gunakan migrate atau seed, dengan opsi --test jika diperlukan.')
}
const stage = target ? 'test' : process.env.APP_STAGE
if (mode === 'seed' && (process.env.VERCEL === '1' || !['development', 'test'].includes(stage ?? ''))) {
  throw new Error('Seed hanya untuk target pengembangan atau pengujian di luar Vercel.')
}
const requireNeon = stage === 'preview' || stage === 'production'
const runtime = databaseUrl(target ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL, 'pooled', requireNeon)
const connectionString = databaseUrl(
  target ? process.env.TEST_DATABASE_URL_UNPOOLED : process.env.DATABASE_URL_UNPOOLED, 'direct', requireNeon,
)
const runtimeTarget = new URL(runtime)
const migrationTarget = new URL(connectionString)
if (runtimeTarget.hostname.replace(/-pooler(?=\.)/, '') !== migrationTarget.hostname ||
    runtimeTarget.pathname !== migrationTarget.pathname || runtimeTarget.port !== migrationTarget.port ||
    ['host', 'port'].some(key => runtimeTarget.searchParams.get(key) !== migrationTarget.searchParams.get(key))) {
  throw new Error('URL pooled dan direct harus menunjuk database pada endpoint yang sama.')
}
const pool = poolFor(connectionString, 1)
const client = await pool.connect()
try {
  if (target || mode === 'seed') {
    const { rows: [db] } = await client.query<{ name: string }>('SELECT current_database() AS name')
    const suffix = target || stage === 'test' ? '_test' : '_dev'
    if (!db.name.endsWith(suffix)) throw new Error('Database fixture harus berakhiran ' + suffix + '.')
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
        `INSERT INTO users(email, display_name, password_hash, email_verified_at) VALUES ($1, $2, $3, now())
          ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash,
            email_verified_at = COALESCE(users.email_verified_at, EXCLUDED.email_verified_at)`,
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
