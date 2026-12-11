import { useEffect, useId, useLayoutEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Eye, EyeOff, Ticket } from 'lucide-react'
import { Link, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, errorMessage, type Session, type TokenState } from './api'
import { nextPath } from './routing'
import { useSession } from './state'
import { Notice, PageTitle, Stage } from './ui'

const passwordHint = 'Gunakan minimal 12 karakter, maksimal 128 byte.'
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validPassword(password: string) {
  return Array.from(password).length >= 12 && new TextEncoder().encode(password).length <= 128
}

function useForm() {
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<{ email?: string; password?: string; displayName?: string; general?: string }>({})

  async function submit(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setErrors({})
    try {
      await action()
    } catch (error) {
      setErrors({ general: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  return { busy, errors, setErrors, submit }
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return message && <p id={id} className="field-error" role="alert">{message}</p>
}

function EmailField({ error, initial }: { error?: string; initial?: string }) {
  const id = useId()
  return <div className="form-field">
    <label htmlFor={id}>Email</label>
    <input id={id} name="email" type="email" autoComplete="email" maxLength={254} defaultValue={initial}
      required aria-invalid={!!error} aria-describedby={error ? id + '-error' : undefined} />
    <FieldError id={id + '-error'} message={error} />
  </div>
}

function PasswordField({ isNew = false, error }: { isNew?: boolean; error?: string }) {
  const [show, setShow] = useState(false)
  const id = useId()
  return <div className="form-field">
    <label htmlFor={id}>{isNew ? 'Kata sandi baru' : 'Kata sandi'}</label>
    <span className="password-input">
      <input id={id} name="password" type={show ? 'text' : 'password'}
        autoComplete={isNew ? 'new-password' : 'current-password'} required maxLength={128}
        aria-invalid={!!error} aria-describedby={error ? id + '-error' : isNew ? id + '-hint' : undefined} />
      <button type="button" className="password-toggle" aria-label={show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
        onClick={() => setShow(value => !value)}>
        {show ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
      </button>
    </span>
    {isNew && !error && <p className="form-hint" id={id + '-hint'}>{passwordHint}</p>}
    <FieldError id={id + '-error'} message={error} />
  </div>
}

export function AuthLayout() {
  return <div className="auth-layout">
    <section className="auth-panel"><Outlet /></section>
    <aside className="auth-art" aria-hidden="true">
      <Stage className="auth-stage" />
      <span className="art-ticket"><Ticket size={44} strokeWidth={1.1} /></span>
    </aside>
  </div>
}

export function LoginPage() {
  const session = useSession()
  const navigate = useNavigate()
  const [query] = useSearchParams()
  const form = useForm()
  const target = nextPath(query.get('lanjut'))

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const email = String(data.get('email')).trim()
    const password = String(data.get('password'))
    if (!emailPattern.test(email) || !validPassword(password)) {
      form.setErrors({ email: !emailPattern.test(email) ? 'Masukkan alamat email yang valid.' : undefined,
        password: !validPassword(password) ? passwordHint : undefined })
      return
    }
    void form.submit(async () => {
      try {
        const signedIn = await api<Session>('/login', { email, password })
        session.set(signedIn)
        navigate(target, { replace: true })
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error
        form.setErrors({ password: error.message })
      }
    })
  }

  return <>
    <PageTitle title="Masuk" description="Masuk untuk mengelola tiket dan permintaan pengalihan Anda." />
    <form className="form-stack" onSubmit={login}>
      <EmailField error={form.errors.email} />
      <PasswordField error={form.errors.password} />
      <Link className="text-link forgot-link" to="/lupa-kata-sandi">Lupa kata sandi?</Link>
      {form.errors.general && <Notice error>{form.errors.general}</Notice>}
      <button className="button primary" disabled={form.busy}>{form.busy ? 'Memeriksa…' : 'Masuk'}<ArrowRight size={17} aria-hidden="true" /></button>
    </form>
    <p className="auth-switch">Belum punya akun? <Link to="/daftar">Daftar</Link></p>
  </>
}

function EmailDelivery({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'available' | 'unavailable' | 'error'>('checking')
  useEffect(() => {
    const controller = new AbortController()
    api<{ emailDelivery: boolean }>('/auth/capabilities', undefined, undefined, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setState(result.emailDelivery ? 'available' : 'unavailable')
      })
      .catch(() => { if (!controller.signal.aborted) setState('error') })
    return () => controller.abort()
  }, [])

  if (state === 'available') return children
  if (state === 'checking') return <p className="muted" role="status">Memeriksa layanan email…</p>
  if (state === 'error') return <Notice error>Status pengiriman email belum dapat diperiksa. Muat ulang halaman.</Notice>
  return <Notice>Pengiriman email belum aktif. Anda tetap bisa masuk dengan akun yang sudah aktif.</Notice>
}

export function RegisterPage() {
  const form = useForm()
  const [sent, setSent] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const displayName = String(data.get('displayName')).trim()
    const email = String(data.get('email')).trim()
    const password = String(data.get('password'))
    if (!displayName || !emailPattern.test(email) || !validPassword(password)) {
      form.setErrors({ displayName: !displayName ? 'Masukkan nama Anda.' : undefined,
        email: !emailPattern.test(email) ? 'Masukkan alamat email yang valid.' : undefined,
        password: !validPassword(password) ? passwordHint : undefined })
      return
    }
    void form.submit(async () => {
      await api('/register', { displayName, email, password })
      setSent(true)
    })
  }

  return <>
    <PageTitle title="Daftar" description="Buat akun, lalu verifikasi email untuk menawarkan atau meminta pengalihan tiket." />
    <EmailDelivery>{sent ? <Notice><strong>Permintaan pendaftaran diterima.</strong>
      <p>Jika alamat bisa didaftarkan, tautan verifikasi akan dikirim. Periksa kotak masuk dan folder spam.</p>
      <Link to="/verifikasi-email">Minta tautan verifikasi</Link>
    </Notice> : <form className="form-stack" onSubmit={submit}>
      <div className="form-field">
        <label htmlFor="display-name">Nama</label>
        <input id="display-name" name="displayName" autoComplete="name" maxLength={100} required
          aria-invalid={!!form.errors.displayName} aria-describedby={form.errors.displayName ? 'name-error' : undefined} />
        <FieldError id="name-error" message={form.errors.displayName} />
      </div>
      <EmailField error={form.errors.email} />
      <PasswordField isNew error={form.errors.password} />
      {form.errors.general && <Notice error>{form.errors.general}</Notice>}
      <button className="button primary" disabled={form.busy}>{form.busy ? 'Mendaftarkan…' : 'Daftar'}</button>
    </form>}</EmailDelivery>
    <p className="auth-switch">Sudah punya akun? <Link to="/masuk">Masuk</Link></p>
  </>
}

function EmailRequest({ verify }: { verify: boolean }) {
  const form = useForm()
  const session = useSession()
  const [sent, setSent] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email')).trim()
    if (!emailPattern.test(email)) {
      form.setErrors({ email: 'Masukkan alamat email yang valid.' })
      return
    }
    void form.submit(async () => {
      await api(verify ? '/email/resend' : '/password/forgot', { email })
      setSent(true)
    })
  }

  if (sent) return <Notice><strong>Permintaan diterima.</strong>
    <p>Jika alamat memenuhi syarat, tautan akan dikirim melalui email. Periksa kotak masuk dan folder spam.</p>
  </Notice>

  return <form className="form-stack" onSubmit={submit}>
    <EmailField error={form.errors.email} initial={verify ? session.value?.user.email : undefined} />
    {form.errors.general && <Notice error>{form.errors.general}</Notice>}
    <button className="button primary" disabled={form.busy}>
      {form.busy ? 'Memproses…' : verify ? 'Kirim tautan verifikasi' : 'Kirim tautan pemulihan'}
    </button>
  </form>
}

export function ForgotPage() {
  return <>
    <PageTitle title="Lupa kata sandi" description="Masukkan alamat email untuk meminta tautan pemulihan." />
    <EmailDelivery><EmailRequest verify={false} /></EmailDelivery>
    <p className="auth-switch"><Link to="/masuk">Kembali ke Masuk</Link></p>
  </>
}

type LinkState = TokenState | 'absent' | 'loading' | 'consumed' | 'error'
const linkMessages = {
  expired: 'Tautan kedaluwarsa. Minta tautan baru untuk melanjutkan.',
  used: 'Tautan ini sudah dipakai.',
  invalid: 'Tautan ini tidak berlaku. Minta tautan baru untuk melanjutkan.',
}

export function EmailLinkPage({ verify = false }: { verify?: boolean }) {
  const location = useLocation()
  const session = useSession()
  const endpoint = verify ? '/email/verify' : '/password/reset'
  const title = verify ? 'Verifikasi email' : 'Atur ulang kata sandi'
  const form = useForm()
  const [state, setState] = useState<LinkState>('loading')
  const [token, setToken] = useState('')
  const [retry, setRetry] = useState(0)

  useLayoutEffect(() => {
    if (location.hash) window.history.replaceState(window.history.state, '', location.pathname + location.search)
  }, [location.key, location.hash, location.pathname, location.search])

  useEffect(() => {
    const secret = new URLSearchParams(location.hash.slice(1)).get('token')
    if (!secret) {
      setState(location.hash ? 'invalid' : 'absent')
      setToken('')
      return
    }
    const controller = new AbortController()
    setToken(secret)
    setState('loading')
    api<{ state: TokenState }>(endpoint + '/status', { token: secret }, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setState(result.state) })
      .catch(() => { if (!controller.signal.aborted) setState('error') })
    return () => controller.abort()
  }, [endpoint, location.hash, retry])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = verify ? undefined : String(new FormData(event.currentTarget).get('password'))
    if (password !== undefined && !validPassword(password)) {
      form.setErrors({ password: passwordHint })
      return
    }
    void form.submit(async () => {
      try {
        await api(endpoint, { token, password })
        setToken('')
        setState('consumed')
        if (verify) void session.refresh()
        else session.set(null)
      } catch (error) {
        if (!(error instanceof ApiError) || !error.tokenState) throw error
        setState(error.tokenState)
      }
    })
  }

  return <>
    <PageTitle title={title} />
    {state === 'loading' && <p className="muted" role="status">Memeriksa tautan…</p>}
    {state === 'error' && <Notice error>Belum bisa memeriksa tautan.{' '}
      <button className="button secondary" onClick={() => setRetry(value => value + 1)}>Coba lagi</button>
    </Notice>}
    {(state === 'expired' || state === 'invalid' || state === 'used') && <Notice error>{linkMessages[state]}</Notice>}
    {state === 'valid' && <form className="form-stack" onSubmit={submit}>
      {verify ? <p className="muted">Tautan siap dipakai. Konfirmasi kepemilikan alamat email Anda.</p> :
        <PasswordField isNew error={form.errors.password} />}
      {form.errors.general && <Notice error>{form.errors.general}</Notice>}
      <button className="button primary" disabled={form.busy}>
        {form.busy ? 'Memproses…' : verify ? 'Verifikasi alamat email' : 'Simpan kata sandi baru'}
      </button>
    </form>}
    {state === 'consumed' && <Notice>{verify ? 'Email terverifikasi.' : 'Kata sandi diperbarui. Masuk dengan kata sandi baru.'}</Notice>}
    {verify && ['absent', 'expired', 'invalid', 'used'].includes(state) && <>
      <p className="panel-copy muted">Masukkan alamat email untuk meminta tautan verifikasi baru.</p>
      <EmailDelivery><EmailRequest verify /></EmailDelivery>
    </>}
    {!verify && ['absent', 'expired', 'invalid', 'used'].includes(state) && <p className="auth-switch">
      {state === 'absent' && 'Buka tautan dari email untuk membuat kata sandi baru. '}
      <Link to="/lupa-kata-sandi">Minta tautan pemulihan</Link>
    </p>}
    <p className="auth-switch"><Link to={session.value ? '/akun' : '/masuk'}>{session.value ? 'Buka akun' : 'Ke halaman Masuk'}</Link></p>
  </>
}
