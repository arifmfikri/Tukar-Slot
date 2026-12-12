import { randomBytes } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { normalizeEmail } from './auth.js'
import { MarketplaceError, transact } from './marketplace.js'

const eventFields = 'id, slug, name, city, starts_at AS "startsAt", description, status'
type OrganizerEvent = {
  id: number; slug: string; name: string; city: string; startsAt: Date
  description: string; status: 'draft' | 'published'
}
type EventInput = Pick<OrganizerEvent, 'name' | 'city' | 'description'> & { startsAt: string }

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const clean = value.trim()
  return clean && Array.from(clean).length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(clean)
    ? clean : undefined
}

export function eventInput(body: Record<string, unknown> | undefined): EventInput {
  const name = text(body?.name, 100)
  const city = text(body?.city, 100)
  const description = text(body?.description, 600)
  if (!name || /[\r\n\t]/.test(name)) throw new MarketplaceError(400, 'Masukkan judul acara 1–100 karakter.')
  if (!city || /[\r\n\t]/.test(city)) throw new MarketplaceError(400, 'Masukkan lokasi acara 1–100 karakter.')
  if (!description) throw new MarketplaceError(400, 'Masukkan deskripsi 1–600 karakter.')
  const startsAt = body?.startsAt
  if (typeof startsAt !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(startsAt)) {
    throw new MarketplaceError(400, 'Masukkan tanggal dan jam acara dalam WIB.')
  }
  const wallTime = new Date(startsAt + ':00Z')
  if (!Number.isFinite(wallTime.getTime()) || wallTime.toISOString().slice(0, 16) !== startsAt) {
    throw new MarketplaceError(400, 'Tanggal atau jam acara tidak valid.')
  }
  return { name, city, description, startsAt: startsAt + ':00+07:00' }
}

export function ticketInput(body: Record<string, unknown> | undefined) {
  const email = normalizeEmail(body?.email)
  if (!email) throw new MarketplaceError(400, 'Masukkan email penerima yang valid.')
  const code = typeof body?.seatCode === 'string' ? body.seatCode.trim() : ''
  if (code.length > 32 || !/^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/.test(code)) {
    throw new MarketplaceError(400, 'Gunakan 1–32 huruf, angka, atau tanda hubung di antara bagian kode tiket.')
  }
  return { email, seatCode: code.toUpperCase() }
}

export async function ownEvents(pool: Pool, organizerId: number) {
  const result = await pool.query<OrganizerEvent>(
    'SELECT ' + eventFields + ' FROM events WHERE organizer_id = $1 ORDER BY starts_at, id', [organizerId],
  )
  return result.rows
}

export async function ownEvent(database: Pool | PoolClient, organizerId: number, id: number, lock = false) {
  const { rows: [event] } = await database.query<OrganizerEvent>(
    'SELECT ' + eventFields + ' FROM events WHERE organizer_id = $1 AND id = $2' + (lock ? ' FOR SHARE' : ''),
    [organizerId, id],
  )
  if (!event) throw new MarketplaceError(404, 'Acara tidak ditemukan.')
  return event
}

export async function createEvent(pool: Pool, organizerId: number, event: EventInput) {
  const namePart = event.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '')
  const slug = (namePart || 'acara') + '-' + randomBytes(6).toString('hex')
  const { rows: [draft] } = await pool.query<OrganizerEvent>(
    `INSERT INTO events (organizer_id, slug, name, city, starts_at, description)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (slug) DO NOTHING RETURNING ` + eventFields,
    [organizerId, slug, event.name, event.city, event.startsAt, event.description],
  )
  if (!draft) throw new MarketplaceError(409, 'Alamat acara bentrok. Coba simpan lagi.')
  return draft
}

export async function updateDraft(pool: Pool, organizerId: number, id: number, event: EventInput) {
  const { rows: [draft] } = await pool.query<OrganizerEvent>(
    `UPDATE events SET name = $3, city = $4, starts_at = $5, description = $6
      WHERE organizer_id = $1 AND id = $2 AND status = 'draft' RETURNING ` + eventFields,
    [organizerId, id, event.name, event.city, event.startsAt, event.description],
  )
  if (draft) return draft
  await ownEvent(pool, organizerId, id)
  throw new MarketplaceError(409, 'Acara yang sudah terbit tidak dapat disunting.')
}

export async function publishEvent(pool: Pool, organizerId: number, id: number) {
  const { rows: [published] } = await pool.query<OrganizerEvent>(
    `UPDATE events SET status = 'published'
      WHERE organizer_id = $1 AND id = $2 AND status = 'draft' RETURNING ` + eventFields,
    [organizerId, id],
  )
  return published ?? ownEvent(pool, organizerId, id)
}

export function issueTicket(pool: Pool, organizerId: number, id: number, ticket: ReturnType<typeof ticketInput>) {
  return transact(pool, async client => {
    if ((await ownEvent(client, organizerId, id, true)).status !== 'published') {
      throw new MarketplaceError(409, 'Terbitkan acara sebelum menerbitkan tiket.')
    }
    const { rows: [owner] } = await client.query<{ id: number }>(
      'SELECT id FROM users WHERE email = $1 AND email_verified_at IS NOT NULL FOR SHARE', [ticket.email],
    )
    if (!owner) throw new MarketplaceError(422, 'Penerima harus memiliki akun dengan email terverifikasi.')
    const { rows: [issued] } = await client.query<{ seatCode: string }>(
      `INSERT INTO tickets (event_id, owner_id, seat_code) VALUES ($1, $2, $3)
        ON CONFLICT (event_id, seat_code) DO NOTHING RETURNING seat_code AS "seatCode"`,
      [id, owner.id, ticket.seatCode],
    )
    if (!issued) throw new MarketplaceError(409, 'Kode tiket sudah digunakan pada acara ini.')
    return issued
  })
}
