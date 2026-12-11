import type { Pool, PoolClient } from 'pg'

export class MarketplaceError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export async function transact<T>(pool: Pool, operation: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  let releaseError: Error | undefined
  try {
    await client.query('BEGIN')
    const result = await operation(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      releaseError = rollbackError instanceof Error ? rollbackError : new Error('Rollback failed')
    }
    throw error
  } finally {
    client.release(releaseError)
  }
}

export function listTicket(pool: Pool, sellerId: number, ticketId: number, priceRupiah: number) {
  return transact(pool, async (client) => {
    const { rows: [ticket] } = await client.query<{ owner_id: number }>(
      'SELECT owner_id FROM tickets WHERE id = $1 FOR UPDATE', [ticketId],
    )
    if (!ticket || ticket.owner_id !== sellerId) {
      throw new MarketplaceError(404, 'Tiket tidak ditemukan di akun Anda.')
    }
    const { rows: [current] } = await client.query<{ id: number; price_rupiah: number }>(
      'SELECT id, price_rupiah FROM listings WHERE ticket_id = $1 AND transferred_at IS NULL', [ticketId],
    )
    if (current) {
      if (current.price_rupiah !== priceRupiah) throw new MarketplaceError(409, 'Tiket sudah ditawarkan.')
      return { id: current.id, created: false }
    }
    const { rows: [listing] } = await client.query<{ id: number }>(
      'INSERT INTO listings (ticket_id, seller_id, price_rupiah) VALUES ($1, $2, $3) RETURNING id',
      [ticketId, sellerId, priceRupiah],
    )
    return { id: listing.id, created: true }
  })
}

export function requestTransfer(pool: Pool, buyerId: number, listingId: number) {
  return transact(pool, async (client) => {
    const { rows: [listing] } = await client.query<{ seller_id: number; transferred_at: Date | null }>(
      'SELECT seller_id, transferred_at FROM listings WHERE id = $1 FOR UPDATE', [listingId],
    )
    if (!listing) throw new MarketplaceError(404, 'Penawaran tidak ditemukan.')
    if (listing.seller_id === buyerId) throw new MarketplaceError(403, 'Anda memegang tiket ini.')
    if (listing.transferred_at) throw new MarketplaceError(409, 'Tiket sudah dialihkan.')

    const { rows: [current] } = await client.query<{ id: number; buyer_id: number }>(
      "SELECT id, buyer_id FROM transfer_requests WHERE listing_id = $1 AND status = 'pending'", [listingId],
    )
    if (current) {
      if (current.buyer_id !== buyerId) throw new MarketplaceError(409, 'Penawaran sedang menunggu persetujuan.')
      return { id: current.id, created: false }
    }

    const { rows: [request] } = await client.query<{ id: number }>(
      'INSERT INTO transfer_requests (listing_id, buyer_id) VALUES ($1, $2) RETURNING id', [listingId, buyerId],
    )
    return { id: request.id, created: true }
  })
}

type Decision = 'approved' | 'rejected' | 'withdrawn'

export function resolveTransfer(pool: Pool, actorId: number, requestId: number, decision: Decision) {
  return transact(pool, async (client) => {
    const { rows: [listing] } = await client.query<{
      id: number; ticket_id: number; seller_id: number; transferred_at: Date | null
    }>(
      `SELECT l.id, l.ticket_id, l.seller_id, l.transferred_at
        FROM listings l JOIN transfer_requests r ON r.listing_id = l.id
        WHERE r.id = $1 FOR UPDATE OF l`, [requestId],
    )
    if (!listing) throw new MarketplaceError(404, 'Permintaan tidak ditemukan.')
    const { rows: [request] } = await client.query<{ buyer_id: number; status: 'pending' | Decision }>(
      'SELECT buyer_id, status FROM transfer_requests WHERE id = $1 FOR UPDATE', [requestId],
    )
    const authorizedActor = decision === 'withdrawn' ? request.buyer_id : listing.seller_id
    if (actorId !== authorizedActor) throw new MarketplaceError(404, 'Permintaan tidak ditemukan.')
    if (request.status === decision) return { status: decision, changed: false }
    if (request.status !== 'pending' || listing.transferred_at) {
      throw new MarketplaceError(409, 'Permintaan sudah diputuskan.')
    }

    if (decision === 'approved') {
      const transferred = await client.query(
        'UPDATE tickets SET owner_id = $1 WHERE id = $2 AND owner_id = $3',
        [request.buyer_id, listing.ticket_id, listing.seller_id],
      )
      if (transferred.rowCount !== 1) throw new MarketplaceError(409, 'Pemegang tiket sudah berubah.')
      await client.query('UPDATE listings SET transferred_at = now() WHERE id = $1', [listing.id])
      await client.query(
        `INSERT INTO ticket_transfers (request_id, listing_id, ticket_id, seller_id, buyer_id)
          VALUES ($1, $2, $3, $4, $5)`,
        [requestId, listing.id, listing.ticket_id, listing.seller_id, request.buyer_id],
      )
    }
    await client.query('UPDATE transfer_requests SET status = $1, resolved_at = now() WHERE id = $2',
      [decision, requestId],
    )
    return { status: decision, changed: true }
  })
}
