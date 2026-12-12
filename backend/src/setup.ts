import { readdir, readFile } from 'node:fs/promises'
import { databaseUrl, poolFor, previewDatabaseName } from './database.js'
import { acceptablePassword, demoEmails, hashPassword } from './auth.js'

const mode = process.argv[2]
const target = process.argv[3]
const test = target === '--test'
const preview = target === '--preview'
if (!['migrate', 'seed'].includes(mode) || (target && !test && !preview)) {
  throw new Error('Gunakan migrate atau seed, dengan opsi --test atau --preview jika diperlukan.')
}
const stage = test ? 'test' : process.env.APP_STAGE
if (preview !== (stage === 'preview') || (preview && process.env.VERCEL === '1')) {
  throw new Error('Migrasi dan seed preview harus dijalankan dengan konfigurasi preview dari terminal operator.')
}
if (mode === 'seed' && (process.env.VERCEL === '1' || !['development', 'test', 'preview'].includes(stage ?? ''))) {
  throw new Error('Seed hanya untuk target pengembangan, pengujian, atau preview khusus di luar Vercel.')
}
const requireNeon = stage === 'preview' || stage === 'production'
const runtime = databaseUrl(test ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL, 'pooled', requireNeon)
const connectionString = databaseUrl(
  test ? process.env.TEST_DATABASE_URL_UNPOOLED : process.env.DATABASE_URL_UNPOOLED, 'direct', requireNeon,
)
const runtimeTarget = new URL(runtime)
const migrationTarget = new URL(connectionString)
if (runtimeTarget.hostname.replace(/-pooler(?=\.)/, '') !== migrationTarget.hostname ||
    runtimeTarget.pathname !== migrationTarget.pathname || runtimeTarget.port !== migrationTarget.port ||
    ['host', 'port'].some(key => runtimeTarget.searchParams.get(key) !== migrationTarget.searchParams.get(key))) {
  throw new Error('URL pooled dan direct harus menunjuk database pada endpoint yang sama.')
}
const previewName = preview ? previewDatabaseName(connectionString) : undefined
if (preview) previewDatabaseName(runtime)
const pool = poolFor(connectionString, 1)
const client = await pool.connect()
try {
  if (preview || test || mode === 'seed') {
    const { rows: [db] } = await client.query<{ name: string }>('SELECT current_database() AS name')
    if (previewName) {
      if (db.name !== previewName) throw new Error('Database aktif tidak cocok dengan target preview.')
    } else {
      const suffix = stage === 'test' ? '_test' : '_dev'
      if (!db.name.endsWith(suffix)) throw new Error('Database fixture harus berakhiran ' + suffix + '.')
    }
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
        `INSERT INTO users(email, display_name, password_hash, email_verified_at, role) VALUES ($1, $2, $3, now(), $4)
          ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash,
            email_verified_at = COALESCE(users.email_verified_at, EXCLUDED.email_verified_at),
            role = CASE WHEN EXCLUDED.role = 'organizer' THEN EXCLUDED.role ELSE users.role END`,
        [email, name, await hashPassword(password), email === demoEmails.organizer ? 'organizer' : 'participant'],
      )
    }
    await client.query(
      `INSERT INTO events (organizer_id, slug, name, city, starts_at, description, initial_sale_sold_out, status)
        SELECT id, 'pendar-malam', 'Pendar Malam', 'Bandung', '2026-12-19 19:00:00+07',
               'Konser fiktif di Bandung. Lihat tiket ekstra yang ditawarkan penonton.', true, 'published'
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
  const action = mode === 'migrate' ? 'Migrasi selesai.' : 'Seed Pendar Malam selesai.'
  console.log(previewName ? previewName + ' · ' + action : action)
} catch (error) {
  await client.query('ROLLBACK')
  throw error
} finally {
  client.release()
  await pool.end()
}
