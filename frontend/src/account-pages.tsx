import { ArrowRight, History, Inbox, LogOut, RotateCw, Ticket, UserRound, CalendarDays } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { api, ApiError, errorMessage, type Account, type Decision, type Session, type TransferRequest } from './api'
import { loginPath } from './routing'
import { useCatalog, useSession } from './state'
import { Avatar, clockFormat, Notice, PageTitle, rupiah, TextLink } from './ui'

const navigation = [
  { path: '/tiket-saya', label: 'Tiket Saya', icon: Ticket },
  { path: '/permintaan', label: 'Permintaan', icon: Inbox },
  { path: '/riwayat', label: 'Riwayat', icon: History },
  { path: '/akun', label: 'Akun', icon: UserRound, CalendarDays },
]

const decisionLabels = {
  pending: 'Menunggu persetujuan', approved: 'Tiket dialihkan', rejected: 'Permintaan ditolak', withdrawn: 'Permintaan ditarik',
}

type PrivateData = {
  session: Session
  account?: Account
  busy: boolean
  loading: boolean
  refresh: () => Promise<void>
  update: (path: string, payload: object, message: string) => void
}
const useAccount = () => useOutletContext<PrivateData>()

export function ProtectedLayout() {
  const { value: session, error, refresh } = useSession()
  const location = useLocation()
  if (error) return <><PageTitle title="Akun" /><Notice error>{error}
    <button className="button secondary" onClick={() => void refresh()}>Coba lagi</button></Notice></>
  if (session === undefined) return <><PageTitle title="Akun" /><p className="muted" role="status">Memeriksa sesi…</p></>
  if (session === null) return <Navigate replace to={loginPath(location.pathname)} />
  return <AccountLayout key={session.user.id} session={session} />
}

function AccountLayout({ session }: { session: Session }) {
  const { set: setSession } = useSession()
  const { refresh: refreshCatalog } = useCatalog()
  const generation = useRef(0)
  const lock = useRef(false)
  const [account, setAccount] = useState<Account>()
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [readError, setReadError] = useState('')
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>()

  const refresh = useCallback(async () => {
    const request = ++generation.current
    setLoading(true)
    try {
      const result = await api<Account>('/me')
      if (generation.current === request) {
        setAccount(result)
        setReadError('')
      }
    } catch (error) {
      if (generation.current !== request) return
      if (error instanceof ApiError && error.status === 401) setSession(null)
      else setReadError(errorMessage(error))
    } finally {
      if (generation.current === request) setLoading(false)
    }
  }, [setSession])

  useEffect(() => {
    void refresh()
    return () => { generation.current++ }
  }, [refresh])

  async function update(path: string, payload: object, message: string) {
    if (lock.current) return
    lock.current = true
    setFeedback(undefined)
    setBusy(true)
    try {
      await api(path, payload, session)
      setFeedback({ text: message })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setSession(null)
      setFeedback({ text: errorMessage(error), error: true })
    } finally {
      await Promise.all([refresh(), refreshCatalog()])
      lock.current = false
      setBusy(false)
    }
  }

  return <div className="account-layout">
    <nav className="account-nav" aria-label="Halaman akun">
      <div className="account-identity"><Avatar user={session.user} /><strong>{session.user.displayName}</strong></div>
      {session.user.role === 'organizer' && (
        <NavLink to="/penyelenggara"><CalendarDays size={17} aria-hidden="true" />Penyelenggara</NavLink>
      )}
      {navigation.map(({ path, label, icon: Icon }) =>
        <NavLink key={path} to={path}><Icon size={17} aria-hidden="true" />{label}</NavLink>)}
    </nav>
    <div className="account-page">
      {!session.user.emailVerified && <Notice>Verifikasi email untuk menawarkan tiket atau mengajukan pengalihan.
        <TextLink href="/verifikasi-email">Verifikasi email</TextLink></Notice>}
      {readError && <Notice error>{readError}
        <button className="button secondary" disabled={loading} onClick={() => void refresh()}>Coba lagi</button>
      </Notice>}
      {feedback && <Notice error={feedback.error}>{feedback.text}</Notice>}
      <Outlet context={{ session, account, loading, busy: busy || !!readError, refresh, update } satisfies PrivateData} />
    </div>
  </div>
}

function RefreshAccount() {
  const { refresh, loading, busy } = useAccount()
  return <button className="button secondary" disabled={loading || busy} onClick={() => void refresh()}>
    <RotateCw size={16} aria-hidden="true" />Segarkan
  </button>
}

export function TicketsPage() {
  const { account, session, busy, loading, update } = useAccount()

  function offer(event: FormEvent<HTMLFormElement>, id: number) {
    event.preventDefault()
    const priceRupiah = Number(new FormData(event.currentTarget).get('price'))
    update('/tickets/' + id + '/listings', { priceRupiah }, 'Penawaran dibuka.')
  }

  return <>
    <PageTitle title="Tiket Saya" description="Lihat tiket yang Anda pegang dan tawarkan tiket ekstra." />
    {!account && loading && <p className="muted" role="status">Memuat tiket…</p>}
    {account?.tickets.length === 0 && <div className="empty-state">
      <p>Anda belum memegang tiket.</p><TextLink href="/acara">Jelajahi acara</TextLink>
    </div>}
    {account?.tickets.map(ticket => <article className="surface owned-ticket" key={ticket.id}>
      <div className="ticket-info">
        <span className="ticket-icon"><Ticket size={24} aria-hidden="true" /></span>
        <div><p className="eyebrow">Kursi {ticket.seatCode}</p><h2>{ticket.eventName}</h2></div>
      </div>
      {ticket.listingId ? <div className="owned-status"><span className="status status-open">Sedang ditawarkan</span>
        <TextLink href="/permintaan">Lihat permintaan</TextLink></div> :
        session.user.emailVerified && <form className="listing-form" onSubmit={event => offer(event, ticket.id)}>
          <label className="form-field">Harga penawaran (Rp)
            <input type="number" inputMode="numeric" name="price" min="0" max="100000000" step="1" required />
          </label>
          <button className="button primary" disabled={busy}>Tawarkan tiket <ArrowRight size={16} aria-hidden="true" /></button>
        </form>}
    </article>)}
  </>
}

function Requests({ requests, direction }: { requests: TransferRequest[]; direction: 'received' | 'sent' }) {
  const { update, busy } = useAccount()
  function decide(id: number, decision: Decision) {
    update('/requests/' + id + '/decision', { decision }, decisionLabels[decision] + '.')
  }
  return <section className="account-section" aria-label={direction === 'received' ? 'Permintaan masuk' : 'Permintaan keluar'}>
    <h2>{direction === 'received' ? 'Masuk' : 'Keluar'}</h2>
    {!requests.length ? <p className="empty-state">Belum ada permintaan {direction === 'received' ? 'masuk' : 'keluar'}.</p> :
      <ul className="surface account-list">{requests.map(request => <li key={request.id}>
        <div className="request-info">
          <strong>{request.seatCode} · {request.eventName}</strong>
          <p className="muted">{direction === 'received' ? 'Dari' : 'Kepada'} {request.name} · {rupiah.format(request.priceRupiah)}</p>
          <span className={'status status-' + (request.status === 'pending' ? 'pending' : 'muted')}>{decisionLabels[request.status]}</span>
        </div>
        {request.status === 'pending' && <div className="button-row">{direction === 'received' ? <>
          <button className="button primary" disabled={busy} onClick={() => decide(request.id, 'approved')}>Setujui</button>
          <button className="button secondary" disabled={busy} onClick={() => decide(request.id, 'rejected')}>Tolak</button>
        </> : <button className="button secondary" disabled={busy} onClick={() => decide(request.id, 'withdrawn')}>Tarik permintaan</button>}</div>}
      </li>)}</ul>}
  </section>
}

export function RequestsPage() {
  const { account, loading } = useAccount()
  return <>
    <PageTitle title="Permintaan" description="Kelola permintaan pengalihan masuk dan keluar." aside={<RefreshAccount />} />
    {!account && loading && <p className="muted" role="status">Memuat permintaan…</p>}
    {account && <>
      <Requests direction="received" requests={account.requests.filter(item => item.direction === 'received')} />
      <Requests direction="sent" requests={account.requests.filter(item => item.direction === 'sent')} />
    </>}
  </>
}

export function HistoryPage() {
  const { account, loading } = useAccount()
  return <>
    <PageTitle title="Riwayat" description="Pengalihan tiket yang sudah selesai." aside={<RefreshAccount />} />
    {!account && loading && <p className="muted" role="status">Memuat riwayat…</p>}
    {account && !account.history.length && <p className="empty-state">Belum ada pengalihan tiket.</p>}
    {!!account?.history.length && <ul className="surface account-list">
      {account.history.map(item => <li key={item.id}>
        <div><strong>{item.seatCode} · {item.eventName}</strong>
          <p className="muted">{item.direction === 'received' ? 'Diterima dari' : 'Dialihkan kepada'} {item.name}</p></div>
        <time className="muted" dateTime={item.transferredAt}>{clockFormat.format(new Date(item.transferredAt))} WIB</time>
      </li>)}
    </ul>}
  </>
}

export function AccountPage() {
  const { session } = useAccount()
  const state = useSession()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function logout() {
    setBusy(true)
    setError('')
    try {
      await api('/logout', {}, session)
      state.set(null)
      navigate('/masuk', { replace: true })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) state.set(null)
      else setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <PageTitle title="Akun" />
    <section className="surface profile" aria-label="Informasi akun">
      <Avatar user={session.user} size="large" />
      <div><h2>{session.user.displayName}</h2><p className="muted">{session.user.email}</p>
        <span className={'status status-' + (session.user.emailVerified ? 'open' : 'pending')}>
          {session.user.emailVerified ? 'Email terverifikasi' : 'Email belum terverifikasi'}
        </span></div>
      {error && <Notice error>{error}</Notice>}
      <button className="button secondary" disabled={busy} onClick={() => void logout()}><LogOut size={17} aria-hidden="true" />Keluar</button>
    </section>
  </>
}
