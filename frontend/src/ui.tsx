import type { ReactNode } from 'react'
import { ArrowRight, CalendarDays, MapPin, Ticket } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Concert, User } from './api'

export const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' })
export const clockFormat = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta',
})

export function Stage({ className = '' }: { className?: string }) {
  return <div className={'stage ' + className} aria-hidden="true">
    <span className="stage-grid" />
    <span className="stage-truss" />
    <span className="stage-beam beam-left" /><span className="stage-beam beam-right" />
    <span className="stage-arch" />
    <span className="stage-platform" />
    <span className="stage-crowd" />
  </div>
}

export function EventMeta({ concert }: { concert: Concert }) {
  return <p className="event-meta">
    <span><MapPin size={16} aria-hidden="true" />{concert.city}</span>
    <span><CalendarDays size={16} aria-hidden="true" />
      <time dateTime={concert.startsAt}>{dateFormat.format(new Date(concert.startsAt))}</time></span>
  </p>
}

export function PageTitle({ title, description, aside }: { title: string; description?: string; aside?: ReactNode }) {
  return <>
    <title>{title + ' · TukarSlot'}</title>
    <div className="page-heading">
      <div><h1 tabIndex={-1}>{title}</h1>{description && <p>{description}</p>}</div>
      {aside}
    </div>
  </>
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div className={'notice' + (error ? ' notice-error' : '')} role={error ? 'alert' : 'status'}>{children}</div>
}

export function Avatar({ user, size = 'small' }: { user: User; size?: 'small' | 'large' }) {
  const initials = user.displayName.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase()
  return <span className={'avatar avatar-' + size} aria-hidden="true">{initials || 'T'}</span>
}

export function Brand() {
  return <Link to="/" className="brand"><span><Ticket size={21} aria-hidden="true" /></span>TukarSlot</Link>
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link to={href} className="text-link">{children}<ArrowRight size={16} aria-hidden="true" /></Link>
}

export function EventCard({ concert }: { concert: Concert }) {
  const available = concert.listings.filter(listing => listing.status === 'available')
  const status = available.length ? 'Tiket ekstra tersedia' :
    concert.listings.some(listing => listing.status === 'pending') ? 'Menunggu persetujuan' :
    concert.listings.length ? 'Tiket dialihkan' : 'Belum ada tiket ekstra'
  const lowest = available.length ? Math.min(...available.map(listing => listing.priceRupiah)) : null
  return <article className="event-card">
    <Stage className="card-stage" />
    <div className="event-card-copy">
      <h3>{concert.name}</h3>
      <EventMeta concert={concert} />
      <div className="event-availability">
        {concert.initialSaleSoldOut && <span className="status status-muted">Penjualan awal habis</span>}
        <span className={'status ' + (available.length ? 'status-open' : 'status-muted')}>{status}</span>
      </div>
      <div className="event-card-bottom">
        {lowest !== null && <span className="card-price">{available.length > 1 ? 'Mulai ' : ''}{rupiah.format(lowest)}</span>}
        <TextLink href={'/acara/' + concert.slug}><span>Lihat detail<span className="sr-only"> {concert.name}</span></span></TextLink>
      </div>
    </div>
  </article>
}
