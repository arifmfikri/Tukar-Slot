import { useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, RotateCw } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { api, ApiError, errorMessage, type Listing } from './api'
import { loginPath } from './routing'
import { useCatalog, useSession } from './state'
import { EventCard, EventMeta, Notice, PageTitle, rupiah, Stage, TextLink } from './ui'

function CatalogRead({ preview = false }: { preview?: boolean }) {
  const events = useCatalog()
  if (events.error && !events.value) return <Notice error>{events.error}
    <button className="button secondary" onClick={() => void events.refresh()} disabled={events.loading}>Coba lagi</button>
  </Notice>
  if (!events.value) return <p className="muted" role="status">Memuat acara…</p>
  if (!events.value.length) return <p className="empty-state">Belum ada acara.</p>
  return <div className="catalog-grid">{(preview ? events.value.slice(0, 2) : events.value).map(event =>
    <EventCard key={event.slug} concert={event} />)}</div>
}

export function HomePage() {
  return <>
    <title>TukarSlot · Pasar tiket ekstra</title>
    <section className="hero">
      <div className="hero-copy">
        <p className="eyebrow">Pasar tiket ekstra konser</p>
        <h1 tabIndex={-1}>Tiket ekstra.<br /><em>Malam berlanjut.</em></h1>
        <p className="hero-description">Temukan tiket konser dari penonton yang berhalangan hadir, atau tawarkan tiket yang tak bisa Anda pakai.</p>
        <div className="hero-actions">
          <Link className="button primary" to="/acara">Jelajahi acara <ArrowRight size={18} aria-hidden="true" /></Link>
          <Link className="button secondary" to="/tiket-saya">Tawarkan tiket <ArrowUpRight size={17} aria-hidden="true" /></Link>
        </div>
      </div>
      <div className="hero-visual"><Stage className="hero-stage" /></div>
    </section>
    <section className="catalog-preview" aria-labelledby="preview-heading">
      <div className="section-heading">
        <h2 id="preview-heading">Di katalog</h2>
        <TextLink href="/acara">Lihat semua acara</TextLink>
      </div>
      <CatalogRead preview />
    </section>
  </>
}

export function CatalogPage() {
  return <>
    <PageTitle title="Katalog acara" description="Jelajahi konser dan lihat ketersediaan tiket ekstra." />
    <CatalogRead />
  </>
}

const listingStates = {
  available: { label: 'Tersedia', tone: 'open' },
  pending: { label: 'Menunggu persetujuan', tone: 'pending' },
  transferred: { label: 'Tiket dialihkan', tone: 'muted' },
}

export function EventPage() {
  const { slug } = useParams()
  const catalog = useCatalog()
  const session = useSession()
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>()
  const [busy, setBusy] = useState(false)
  const event = catalog.value?.find(concert => concert.slug === slug)

  async function request(listing: Listing) {
    if (!session.value || busy) return
    setBusy(true)
    setFeedback(undefined)
    try {
      await api('/listings/' + listing.id + '/requests', {}, session.value)
      setFeedback({ text: 'Permintaan pengalihan dikirim.' })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) session.set(null)
      setFeedback({ text: errorMessage(error), error: true })
    } finally {
      await catalog.refresh()
      setBusy(false)
    }
  }

  if (!event) {
    if (!catalog.error && catalog.value) return <NotFound />
    return <>
      <PageTitle title="Detail acara" />
      <CatalogRead />
    </>
  }

  return <>
    <Link className="back-link" to="/acara"><ArrowLeft size={17} aria-hidden="true" />Kembali ke katalog</Link>
    <PageTitle title={event.name} aside={
      <button className="button secondary" disabled={catalog.loading || busy} onClick={() => void catalog.refresh()}>
        <RotateCw size={16} aria-hidden="true" /> Segarkan
      </button>} />
    <div className="detail-meta"><EventMeta concert={event} />
      {event.initialSaleSoldOut && <span className="status status-muted">Penjualan awal habis</span>}</div>
    <div className="detail-grid">
      <div className="detail-poster"><Stage className="detail-stage" /></div>
      <section className="surface listing-panel" aria-label="Tiket ekstra">
        <h2>Tiket ekstra</h2>
        <p className="muted panel-copy">{event.description}</p>
        {catalog.error && <Notice error>{catalog.error}</Notice>}
        {feedback && <Notice error={feedback.error}><p>{feedback.text}</p>
          {!feedback.error && <TextLink href="/permintaan">Lihat permintaan</TextLink>}
        </Notice>}
        {!event.listings.length && <p className="empty-state">Belum ada tiket ekstra yang ditawarkan.</p>}
        {event.listings.map(listing => {
          const status = listingStates[listing.status]
          const owns = session.value?.user.id === listing.sellerId
          return <article className="listing" key={listing.id}>
            <div className="listing-head">
              <div><span className="eyebrow">Kursi</span><h3>{listing.seatCode}</h3></div>
              <div className="listing-price"><span>Harga penawaran</span><strong>{rupiah.format(listing.priceRupiah)}</strong></div>
            </div>
            <span className={'status status-' + status.tone}>{status.label}</span>
            {listing.status === 'pending' && <p className="muted panel-copy">Penjual sedang meninjau permintaan.</p>}
            {listing.status === 'transferred' && <p className="muted panel-copy">Tiket sudah berpindah pemegang.</p>}
            {listing.status === 'available' && <div className="listing-action">
              <p className="muted">Ditawarkan oleh {listing.sellerName}.</p>
              {owns ? <TextLink href="/tiket-saya">Kelola tiket ini</TextLink> :
                session.value ? session.value.user.emailVerified ?
                  <button className="button primary" disabled={busy || !!catalog.error} onClick={() => void request(listing)}>
                    Ajukan pengalihan <ArrowRight size={17} aria-hidden="true" />
                  </button> :
                  <Link className="button secondary" to="/verifikasi-email">Verifikasi email untuk mengajukan</Link> :
                session.value === null ?
                  <Link className="button primary" to={loginPath('/acara/' + event.slug)}>
                    Ajukan pengalihan <ArrowRight size={17} aria-hidden="true" />
                  </Link> :
                  session.error ? <button className="button secondary" onClick={() => void session.refresh()}>Periksa sesi lagi</button> :
                    <p className="muted" role="status">Memeriksa sesi…</p>}
            </div>}
          </article>
        })}
      </section>
    </div>
  </>
}

export function NotFound() {
  return <div className="not-found">
    <PageTitle title="Halaman tidak ditemukan" description="Periksa alamat halaman atau kembali ke katalog acara." />
    <Link className="button primary" to="/acara">Buka katalog <ArrowRight size={17} aria-hidden="true" /></Link>
  </div>
}
