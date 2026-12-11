import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowRight, CalendarClock, MapPin, Ticket, UserRound } from 'lucide-react'
import { api, ApiError, type Account, type Concert, type Decision, type Listing, type Session, type TicketItem } from './api'

const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' })
const timestamp = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta',
})

const listingStatus = {
  available: { text: 'Tersedia', tone: 'mint' },
  pending: { text: 'Menunggu persetujuan', tone: 'pink' },
  transferred: { text: 'Tiket dialihkan', tone: 'mint' },
}
const requestStatus = {
  pending: 'Menunggu persetujuan', approved: 'Tiket dialihkan',
  rejected: 'Permintaan ditolak', withdrawn: 'Permintaan ditarik',
}

function Stage({ className }: { className: string }) {
  return <div className={'stage ' + className} aria-hidden="true">
    <span className="stage-truss" />
    <span className="stage-beam beam-left" /><span className="stage-beam beam-right" />
    <span className="stage-arch" />
    <span className="stage-platform" />
    <span className="stage-crowd" />
  </div>
}

function EventMeta({ concert }: { concert: Concert }) {
  return <p className="event-meta">
    <span><MapPin size={16} aria-hidden="true" />{concert.city}</span>
    <span><CalendarClock size={16} aria-hidden="true" />
      <time dateTime={concert.startsAt}>{date.format(new Date(concert.startsAt))}</time></span>
  </p>
}

function Status({ status }: { status?: Listing['status'] }) {
  const label = status ? listingStatus[status] : { text: 'Belum ada tiket ekstra', tone: 'neutral' }
  return <span className={'badge ' + label.tone}><span />{label.text}</span>
}

function TicketOffer({ ticket, busy, offer }: {
  ticket: TicketItem; busy: boolean; offer: (id: number, priceRupiah: number) => void
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    offer(ticket.id, Number(new FormData(event.currentTarget).get('price')))
  }

  return <li className="account-row">
    <strong>{ticket.seatCode} · {ticket.eventName}</strong>
    {ticket.listingId ? <p>Tiket sedang ditawarkan.</p> :
      <form className="listing-form" onSubmit={submit}>
        <label>Harga penawaran (Rp)
          <input name="price" inputMode="numeric" type="number" min="0" max="100000000" step="1" required />
        </label>
        <button className="primary" disabled={busy}>Tawarkan {ticket.seatCode}</button>
      </form>}
  </li>
}

type Notice = { text: string; error?: boolean }
const messageFor = (error: unknown) => error instanceof ApiError ? error.message :
  'Tidak dapat menghubungi TukarSlot. Periksa koneksi dan segarkan data.'

export function App() {
  const [events, setEvents] = useState<Concert[]>()
  const [selected, setSelected] = useState<string>()
  const [session, setSession] = useState<Session | null>()
  const [account, setAccount] = useState<Account>()
  const [catalogError, setCatalogError] = useState('')
  const [accountError, setAccountError] = useState('')
  const [publicNotice, setPublicNotice] = useState<Notice>()
  const [accountNotice, setAccountNotice] = useState<Notice>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  async function loadCatalog() {
    try {
      setEvents(await api<Concert[]>('/events'))
      setCatalogError('')
    } catch (error) {
      setCatalogError(messageFor(error))
    }
  }

  async function loadAccount() {
    try {
      setAccount(await api<Account>('/me'))
      setAccountError('')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSession(null)
        setAccount(undefined)
      }
      setAccountError(messageFor(error))
    }
  }

  async function loadSession() {
    try {
      const current = await api<Session | null>('/session')
      setSession(current)
      setAccountError('')
      if (current) await loadAccount()
    } catch (error) {
      setAccountError(messageFor(error))
    }
  }

  useEffect(() => {
    void loadCatalog()
    void loadSession()
  }, [])

  const concert = events?.find(event => event.slug === selected) ?? events?.[0]

  async function act(work: () => Promise<void>, showNotice: (notice?: Notice) => void) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    showNotice(undefined)
    try {
      await work()
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && session) {
        setSession(null)
        setAccount(undefined)
      }
      showNotice({ text: messageFor(error), error: true })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    void act(async () => {
      const current = await api<Session>('/login', { email: fields.get('email'), password: fields.get('password') })
      form.reset()
      setSession(current)
      setAccountNotice({ text: 'Anda sudah masuk.' })
      await loadAccount()
    }, setAccountNotice)
  }

  function logout() {
    if (!session) return
    void act(async () => {
      await api('/logout', {}, session)
      setSession(null)
      setAccount(undefined)
      setAccountError('')
      setPublicNotice(undefined)
      setAccountNotice({ text: 'Anda sudah keluar.' })
    }, setAccountNotice)
  }

  function update(path: string, body: object, feedback: string, fromDetail = false) {
    if (!session) return
    const showNotice = fromDetail ? setPublicNotice : setAccountNotice
    void act(async () => {
      try {
        await api(path, body, session)
        showNotice({ text: feedback })
      } finally {
        await Promise.all([loadCatalog(), loadAccount()])
      }
    }, showNotice)
  }

  function decide(id: number, decision: Decision) {
    update('/requests/' + id + '/decision', { decision }, requestStatus[decision] + '.')
  }

  function refresh(fromDetail: boolean) {
    void act(async () => {
      await Promise.all([loadCatalog(), loadSession()])
    }, fromDetail ? setPublicNotice : setAccountNotice)
  }

  return <>
    <a className="skip-link" href="#katalog">Lewati ke katalog</a>
    <header className="top">
      <div className="top-inner">
        <a href="#beranda" className="brand">
          <span className="brand-icon"><Ticket size={20} aria-hidden="true" /></span>TukarSlot
        </a>
        <nav aria-label="Navigasi utama"><a href="#katalog">Katalog</a><a href="#detail">Detail acara</a></nav>
        <a href="#akun" className="account-button"><UserRound size={16} aria-hidden="true" />
          {session ? 'Tiket Saya' : 'Masuk'}</a>
      </div>
    </header>

    <main className="shell">
      <section className="hero" id="beranda" tabIndex={-1} aria-labelledby="hero-heading">
        <Stage className="hero-stage" />
        <div className="hero-copy">
          <p className="eyebrow">Pasar tiket konser</p>
          <h1 id="hero-heading">Tiket ekstra,<br /><em>malam berlanjut.</em></h1>
          <p>Temukan tiket ekstra dari penonton yang berhalangan hadir.</p>
          <a className="primary hero-cta" href="#katalog">Jelajahi acara <ArrowDown size={18} aria-hidden="true" /></a>
        </div>
      </section>

      <section className="catalog region" id="katalog" tabIndex={-1} aria-labelledby="catalog-heading">
        <div className="region-head"><h2 id="catalog-heading">Katalog acara</h2></div>
        {catalogError && <div className="notice danger" role="alert">
          {catalogError}<button className="secondary" onClick={() => refresh(true)} disabled={busy}>Coba lagi</button>
        </div>}
        {!catalogError && !events && <p role="status">Memuat katalog…</p>}
        {events?.length === 0 && <p>Belum ada acara.</p>}
        {events?.map(event => <article className="event-card reveal" key={event.slug}>
          <Stage className="catalog-stage" />
          <div className="event-card-copy">
            <p className="event-type">Konser fiktif</p><h3>{event.name}</h3>
            <EventMeta concert={event} />
            <div className="event-card-end">
              {event.initialSaleSoldOut && <strong className="badge">Penjualan awal habis</strong>}
              <Status status={event.listings.find(listing => listing.status === 'available')?.status ??
                event.listings.find(listing => listing.status === 'pending')?.status ?? event.listings[0]?.status} />
              <a className="detail-link" href="#detail" aria-label={'Lihat detail ' + event.name}
                onClick={() => { setSelected(event.slug); setPublicNotice(undefined) }}>
                Lihat detail <ArrowRight size={18} aria-hidden="true" />
              </a>
            </div>
          </div>
        </article>)}
      </section>

      {concert && <section className="event-detail region" id="detail" tabIndex={-1} aria-labelledby="detail-heading">
        <div className="region-head detail-heading">
          <div><p className="event-type">Konser fiktif</p><h2 id="detail-heading">{concert.name}</h2>
            <EventMeta concert={concert} /></div>
          <button className="secondary" type="button" disabled={busy} onClick={() => refresh(true)}>Segarkan acara</button>
        </div>
        <div className="dashboard">
          <div className="concert-poster reveal"><Stage className="detail-stage" /></div>
          <section className="card sale-card" aria-label="Tiket ekstra">
            <h3>Tiket ekstra</h3>
            <p className="panel-copy">{concert.description}</p>
            {concert.initialSaleSoldOut && <p className="panel-copy">Penjualan awal habis.</p>}
            {publicNotice && <p className={'notice' + (publicNotice.error ? ' danger' : '')}
              role={publicNotice.error ? 'alert' : 'status'}>{publicNotice.text}</p>}
            {!concert.listings.length && <p className="summary">Belum ada tiket ekstra yang ditawarkan.</p>}
            {concert.listings.map(listing => <article className="listing" key={listing.id}>
              <div className="sale-head">
                <h3>{listing.seatCode}</h3>
                <div className="price"><span>Harga penawaran</span><strong>{money.format(listing.priceRupiah)}</strong></div>
              </div>
              <Status status={listing.status} />
              {listing.status !== 'transferred' && <p className="panel-copy">Ditawarkan oleh {listing.sellerName}.</p>}
              {listing.status === 'available' && (
                session?.user.id === listing.sellerId ? <p className="panel-copy">Tiket ini milik Anda.</p> :
                <div className="action">{session ?
                  <button className="primary" disabled={busy} onClick={() =>
                    update('/listings/' + listing.id + '/requests', {}, 'Permintaan pengalihan dikirim.', true)}>
                    Ajukan pengalihan <ArrowRight size={18} aria-hidden="true" /></button> :
                  session === null && <a className="primary" href="#akun">Masuk untuk mengajukan</a>}</div>)}
            </article>)}
          </section>
        </div>
      </section>}

      <section className="region" id="akun" tabIndex={-1} aria-labelledby="account-heading">
        <div className="region-head detail-heading">
          <div><h2 id="account-heading">{session ? 'Tiket Saya' : 'Masuk'}</h2>
            {session && <p className="panel-copy">Akun {session.user.displayName}</p>}</div>
          {session && <div className="button-row">
            <button className="secondary" type="button" onClick={() => refresh(false)} disabled={busy}>Segarkan akun</button>
            <button className="secondary" type="button" onClick={logout} disabled={busy}>Keluar</button>
          </div>}
        </div>
        {accountNotice && <p className={'notice' + (accountNotice.error ? ' danger' : '')}
          role={accountNotice.error ? 'alert' : 'status'}>{accountNotice.text}</p>}
        {accountError && <div className="notice danger" role="alert">
          {accountError}<button className="secondary" onClick={() => refresh(false)} disabled={busy}>Muat ulang akun</button>
        </div>}
        {session === undefined && !accountError && <p role="status">Memuat sesi…</p>}
        {session === null && <form className="card login-form" onSubmit={login}>
          <label>Email <input name="email" type="email" autoComplete="username" maxLength={254} required /></label>
          <label>Kata sandi <input name="password" type="password" autoComplete="current-password"
            minLength={12} maxLength={128} required /></label>
          <button className="primary" disabled={busy}>Masuk</button>
        </form>}
        {!!session && !account && !accountError && <p role="status">Memuat tiket…</p>}
        {session && account && <div className="account-grid">
          <section className="card activity" aria-labelledby="owned-heading">
            <h3 id="owned-heading">Tiket yang Anda pegang</h3>
            {account.tickets.length ?
              <ul>{account.tickets.map(ticket => <TicketOffer key={ticket.id} ticket={ticket}
                busy={busy} offer={(id, priceRupiah) => update('/tickets/' + id + '/listings', { priceRupiah }, 'Penawaran dibuka.')} />)}</ul> :
              <p>Anda belum memegang tiket.</p>}
          </section>
          <section className="card activity" aria-labelledby="requests-heading">
            <h3 id="requests-heading">Permintaan pengalihan</h3>
            {account.requests.length ? <ul>{account.requests.map(request => <li className="account-row" key={request.id}>
              <div>
                <strong>{request.seatCode} · {request.eventName}</strong>
                <p>{request.direction === 'received' ? 'Dari' : 'Kepada'} {request.name} · {money.format(request.priceRupiah)}</p>
                <p>{requestStatus[request.status]}</p>
              </div>
              {request.status === 'pending' && <div className="button-row">
                {request.direction === 'received' ? <>
                  <button className="primary" disabled={busy} onClick={() => decide(request.id, 'approved')}>Setujui</button>
                  <button className="secondary" disabled={busy} onClick={() => decide(request.id, 'rejected')}>Tolak</button></> :
                  <button className="secondary" disabled={busy} onClick={() => decide(request.id, 'withdrawn')}>Tarik permintaan</button>}
              </div>}
            </li>)}</ul> : <p>Belum ada permintaan.</p>}
          </section>
          <section className="card activity" aria-labelledby="history-heading">
            <h3 id="history-heading">Riwayat pengalihan</h3>
            {account.history.length ? <ul>{account.history.map(item => <li key={item.id}>
              <div><strong>{item.seatCode} · {item.eventName}</strong>
                <p>{item.direction === 'received' ? 'Diterima dari' : 'Dialihkan kepada'} {item.name}</p></div>
              <time dateTime={item.transferredAt}>{timestamp.format(new Date(item.transferredAt))} WIB</time>
            </li>)}</ul> : <p>Belum ada pengalihan tiket.</p>}
          </section>
        </div>}
      </section>
    </main>
  </>
}
