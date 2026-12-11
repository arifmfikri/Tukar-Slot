export type Listing = {
  id: number
  seatCode: string
  priceRupiah: number
  sellerId: number
  sellerName: string
  status: 'available' | 'pending' | 'transferred'
}

export type Concert = {
  slug: string
  name: string
  city: string
  startsAt: string
  description: string
  initialSaleSoldOut: boolean
  listings: Listing[]
}

export type Session = { user: { id: number; displayName: string }; csrfToken: string }
export type TicketItem = { id: number; seatCode: string; eventName: string; listingId: number | null }
export type Decision = 'approved' | 'rejected' | 'withdrawn'
export type TransferRequest = {
  id: number; seatCode: string; eventName: string; direction: 'sent' | 'received'
  name: string; status: Decision | 'pending'; priceRupiah: number
}
export type TransferHistory = {
  id: number; seatCode: string; eventName: string; direction: 'sent' | 'received'
  name: string; transferredAt: string
}
export type Account = { tickets: TicketItem[]; requests: TransferRequest[]; history: TransferHistory[] }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function api<T>(path: string, body?: object, session?: Session): Promise<T> {
  const response = await fetch('/api' + path, body === undefined ? undefined : {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(session && { 'X-CSRF-Token': session.csrfToken }),
    },
    body: JSON.stringify(body),
  })
  if (response.status === 204) return undefined as T
  const result = await response.json().catch(() => undefined)
  if (!response.ok) throw new ApiError(response.status, result?.error ?? 'Layanan sementara tidak tersedia.')
  if (result === undefined) throw new Error('Respons API tidak dapat dibaca.')
  return result as T
}
