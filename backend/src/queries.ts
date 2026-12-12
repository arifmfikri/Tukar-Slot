export const catalog = `
  SELECT e.slug, e.name, e.city, e.starts_at AS "startsAt", e.description,
    e.initial_sale_sold_out AS "initialSaleSoldOut",
    COALESCE((
      SELECT json_agg(json_build_object(
        'id', l.id, 'seatCode', t.seat_code, 'priceRupiah', l.price_rupiah,
        'sellerId', l.seller_id, 'sellerName', u.display_name,
        'status', CASE WHEN l.transferred_at IS NOT NULL THEN 'transferred'
                       WHEN EXISTS (SELECT 1 FROM transfer_requests r WHERE r.listing_id = l.id AND r.status = 'pending')
                         THEN 'pending' ELSE 'available' END
      ) ORDER BY t.seat_code)
      FROM tickets t
      JOIN LATERAL (
        SELECT id, price_rupiah, seller_id, transferred_at
        FROM listings WHERE ticket_id = t.id ORDER BY id DESC LIMIT 1
      ) l ON true
      JOIN users u ON u.id = l.seller_id
      WHERE t.event_id = e.id
    ), '[]'::json) AS listings
  FROM events e WHERE e.status = 'published' ORDER BY e.starts_at, e.id`

export const myAccount = `
  SELECT
    COALESCE((
      SELECT json_agg(json_build_object('id', t.id, 'seatCode', t.seat_code, 'eventName', e.name,
        'listingId', l.id) ORDER BY t.id)
      FROM tickets t JOIN events e ON e.id = t.event_id
      LEFT JOIN listings l ON l.ticket_id = t.id AND l.transferred_at IS NULL
      WHERE t.owner_id = $1
    ), '[]'::json) AS tickets,
    COALESCE((
      SELECT json_agg(json_build_object(
        'id', r.id, 'seatCode', t.seat_code, 'eventName', e.name,
        'direction', CASE WHEN r.buyer_id = $1 THEN 'sent' ELSE 'received' END,
        'name', CASE WHEN r.buyer_id = $1 THEN s.display_name ELSE b.display_name END,
        'status', r.status, 'priceRupiah', l.price_rupiah
      ) ORDER BY r.id DESC)
      FROM transfer_requests r JOIN listings l ON l.id = r.listing_id
      JOIN tickets t ON t.id = l.ticket_id JOIN events e ON e.id = t.event_id
      JOIN users b ON b.id = r.buyer_id JOIN users s ON s.id = l.seller_id
      WHERE r.buyer_id = $1 OR l.seller_id = $1
    ), '[]'::json) AS requests,
    COALESCE((
      SELECT json_agg(json_build_object(
        'id', h.request_id, 'seatCode', t.seat_code, 'eventName', e.name,
        'direction', CASE WHEN h.buyer_id = $1 THEN 'received' ELSE 'sent' END,
        'name', CASE WHEN h.buyer_id = $1 THEN s.display_name ELSE b.display_name END,
        'transferredAt', h.transferred_at
      ) ORDER BY h.transferred_at DESC, h.request_id DESC)
      FROM ticket_transfers h JOIN tickets t ON t.id = h.ticket_id JOIN events e ON e.id = t.event_id
      JOIN users s ON s.id = h.seller_id JOIN users b ON b.id = h.buyer_id
      WHERE h.seller_id = $1 OR h.buyer_id = $1
    ), '[]'::json) AS history`
