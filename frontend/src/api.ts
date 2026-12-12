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
export type User = { id: number; displayName: string; email: string; emailVerified: boolean; role: 'participant' | 'organizer' }
export type Session = { user: User; csrfToken: string }
export type OrganizerEvent = Pick<Concert, 'slug' | 'name' | 'city' | 'startsAt' | 'description'> & {
  id: number
  status: 'draft' | 'published'
}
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
export type TokenState = 'valid' | 'expired' | 'used' | 'invalid'

export class ApiError extends Error {
  constructor(public status: number, message: string, public tokenState?: TokenState) { super(message) }
}

export async function api<T>(path: string, body?: object, session?: Session, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api' + path, body === undefined ? { signal } : {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(session && { 'X-CSRF-Token': session.csrfToken }),
    },
    body: JSON.stringify(body),
    signal,
  })
  if (response.status === 204) return undefined as T
  const result = await response.json().catch(() => undefined)
  if (!response.ok) throw new ApiError(response.status, result?.error ?? 'Layanan sementara tidak tersedia.', result?.state)
  if (result === undefined) throw new Error('Respons API tidak dapat dibaca.')
  return result as T
}

export const errorMessage = (error: unknown) => error instanceof ApiError ? error.message :
  'Tidak dapat menghubungi TukarSlot. Coba lagi.'
