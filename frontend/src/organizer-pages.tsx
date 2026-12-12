import { useState, type FormEvent } from 'react'
import { ArrowLeft, Plus } from 'lucide-react'
import { Link, Outlet, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, errorMessage, type OrganizerEvent } from './api'
import { useCatalog, useSession, useSource } from './state'
import { clockFormat, Notice, PageTitle, TextLink } from './ui'

type EventInput = Pick<OrganizerEvent, 'name' | 'city' | 'startsAt' | 'description'>

export function OrganizerLayout() {
  const { value: session } = useSession()
  if (session?.user.role !== 'organizer') {
    return <><PageTitle title="Akses penyelenggara" />
      <Notice error>Halaman ini khusus penyelenggara.</Notice>
      <TextLink href="/tiket-saya">Buka Tiket Saya</TextLink>
    </>
  }
  return <Outlet />
}

function EventStatus({ status }: Pick<OrganizerEvent, 'status'>) {
  return <span className={'status status-' + (status === 'published' ? 'open' : 'pending')}>
    {status === 'published' ? 'Terbit' : 'Draf'}
  </span>
}

function Schedule({ event }: { event: OrganizerEvent }) {
  return <p className="muted">{event.city} · <time dateTime={event.startsAt}>
    {clockFormat.format(new Date(event.startsAt))} WIB</time></p>
}

function ReadState({ error, loading, refresh }: { error: string; loading: boolean; refresh: () => Promise<void> }) {
  if (error) return <Notice error>{error}
    <button className="button secondary" onClick={() => void refresh()} disabled={loading}>Coba lagi</button>
  </Notice>
  return <p className="muted" role="status">Memuat acara…</p>
}

export function OrganizerHome() {
  const events = useSource<OrganizerEvent[]>('/organizer/events')
  return <>
    <PageTitle title="Penyelenggara" description="Kelola acara Anda dan terbitkan tiket untuk peserta." aside={
      <Link className="button primary" to="/penyelenggara/acara/baru"><Plus size={17} aria-hidden="true" />Buat acara</Link>
    } />
    {events.error || !events.value ? <ReadState {...events} /> : events.value.length ? (
      <ul className="surface account-list organizer-events">
        {events.value.map(event => <li key={event.id}>
          <div><h2>{event.name}</h2><Schedule event={event} /><p>{event.description}</p></div>
          <div className="organizer-action"><EventStatus status={event.status} />
            <TextLink href={'/penyelenggara/acara/' + event.id}><span>Kelola acara<span className="sr-only"> {event.name}</span></span></TextLink>
          </div>
        </li>)}
      </ul>
    ) : <p className="empty-state">Anda belum memiliki acara.</p>}
  </>
}

function EventForm({ event, busy, onEdit, submit }: {
  event?: OrganizerEvent; busy: boolean; onEdit?: () => void; submit: (event: EventInput) => void
}) {
  const startsAt = event ? new Date(Date.parse(event.startsAt) + 7 * 60 * 60 * 1000).toISOString().slice(0, 16) : ''
  function save(form: FormEvent<HTMLFormElement>) {
    form.preventDefault()
    const data = new FormData(form.currentTarget)
    submit({
      name: String(data.get('name')), city: String(data.get('city')), startsAt: String(data.get('startsAt')),
      description: String(data.get('description')),
    })
  }
  return <form className="surface organizer-form" onSubmit={save} onChange={onEdit}>
    <label className="form-field">Judul acara<input name="name" required disabled={busy} maxLength={100} defaultValue={event?.name} /></label>
    <div className="organizer-fields">
      <label className="form-field">Lokasi<input name="city" required disabled={busy} maxLength={100} defaultValue={event?.city} /></label>
      <label className="form-field">Tanggal dan jam (WIB)
        <input type="datetime-local" name="startsAt" required disabled={busy} defaultValue={startsAt} />
      </label>
    </div>
    <label className="form-field">Deskripsi singkat
      <textarea name="description" rows={4} required maxLength={600} defaultValue={event?.description} />
    </label>
    <button className="button primary" disabled={busy}>{event ? 'Simpan perubahan' : 'Simpan draf'}</button>
  </form>
}

function useOrganizerAction() {
  const session = useSession()
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>()
  async function run<T>(path: string, body: object, complete: (result: T) => Promise<string> | string) {
    if (!session.value || busy) return
    setBusy(true)
    setFeedback(undefined)
    try {
      setFeedback({ text: await complete(await api<T>(path, body, session.value)) })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) session.set(null)
      setFeedback({ text: errorMessage(error), error: true })
    } finally {
      setBusy(false)
    }
  }

  return { busy, run, notice: feedback && <Notice error={feedback.error}>{feedback.text}</Notice> }
}

function OrganizerBack() {
  return <Link className="back-link" to="/penyelenggara"><ArrowLeft size={17} aria-hidden="true" />Kembali ke penyelenggara</Link>
}

export function OrganizerCreate() {
  const navigate = useNavigate()
  const { busy, run, notice } = useOrganizerAction()
  return <>
    <OrganizerBack />
    <PageTitle title="Buat acara" description="Draf hanya terlihat di dashboard Anda." />
    {notice}
    <EventForm busy={busy} submit={data => void run<OrganizerEvent>('/organizer/events', data, event => {
      navigate('/penyelenggara/acara/' + event.id)
      return 'Draf disimpan.'
    })} />
  </>
}

export function OrganizerManage() {
  const { id } = useParams()
  const path = '/organizer/events/' + id
  const events = useSource<OrganizerEvent>(path)
  const [dirty, setDirty] = useState(false)
  const { refresh: refreshCatalog } = useCatalog()
  const { busy, run, notice } = useOrganizerAction()
  const event = events.value

  function issue(form: FormEvent<HTMLFormElement>) {
    form.preventDefault()
    const element = form.currentTarget
    const data = Object.fromEntries(new FormData(element))
    void run<{ seatCode: string }>(path + '/tickets', data, ticket => {
      element.reset()
      return 'Tiket ' + ticket.seatCode + ' diterbitkan.'
    })
  }

  if (!event || events.error) return <><OrganizerBack /><PageTitle title="Kelola acara" /><ReadState {...events} /></>
  return <>
    <OrganizerBack />
    <PageTitle title={event.name} aside={<EventStatus status={event.status} />} />
    <div className="organizer-summary">
      <Schedule event={event} />
      {event.status === 'published' && <><p>{event.description}</p><TextLink href={'/acara/' + event.slug}>Lihat di katalog</TextLink></>}
    </div>
    {notice}
    {event.status === 'draft' ? <>
      <EventForm event={event} busy={busy} onEdit={() => setDirty(true)} submit={data => {
        void run<OrganizerEvent>(path + '/draft', data, saved => {
          events.set(saved)
          setDirty(false)
          return 'Perubahan disimpan.'
        })
      }} />
      <div className="organizer-publish">
        <p className="muted">{dirty ? 'Simpan perubahan sebelum menerbitkan.' : 'Acara terbit akan terlihat di katalog.'}</p>
        <button className="button secondary" disabled={busy || dirty} onClick={() => {
          void run<OrganizerEvent>(path + '/publish', {}, async published => {
            events.set(published)
            await refreshCatalog()
            return 'Acara diterbitkan.'
          })
        }}>Terbitkan acara</button>
      </div>
    </> : <section className="account-section">
      <h2>Terbitkan tiket</h2>
      <form className="surface organizer-form" onSubmit={issue}>
        <div className="organizer-fields">
          <label className="form-field">Email penerima<input type="email" name="email" required disabled={busy} maxLength={254} /></label>
          <label className="form-field">Kode tiket<input name="seatCode" required disabled={busy} maxLength={32} placeholder="B-03" autoCapitalize="characters" /></label>
        </div>
        <p className="muted">Penerima harus sudah memverifikasi email. Kode tiket unik untuk acara ini.</p>
        <button className="button primary" disabled={busy}>Terbitkan tiket</button>
      </form>
    </section>}
  </>
}
