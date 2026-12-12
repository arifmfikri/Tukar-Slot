import { SunMoon, UserRound } from 'lucide-react'
import { LazyMotion, domAnimation, m, useReducedMotion } from 'motion/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, NavLink, Outlet, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { AccountPage, HistoryPage, ProtectedLayout, RequestsPage, TicketsPage } from './account-pages'
import { AuthLayout, EmailLinkPage, ForgotPage, LoginPage, RegisterPage } from './auth-pages'
import { OrganizerCreate, OrganizerHome, OrganizerLayout, OrganizerManage } from './organizer-pages'
import { CatalogPage, EventPage, HomePage, NotFound } from './public-pages'
import { AppData, useSession } from './state'
import { Avatar, Brand } from './ui'

type Theme = 'system' | 'light' | 'dark'

function ThemePicker() {
  const [theme, setTheme] = useState<Theme>(() => {
    const initial = document.documentElement.dataset.theme
    return initial === 'light' || initial === 'dark' ? initial : 'system'
  })

  function change(next: Theme) {
    document.documentElement.dataset.theme = next
    try {
      if (next === 'system') localStorage.removeItem('tukarslot-theme')
      else localStorage.setItem('tukarslot-theme', next)
    } catch {
      // Tema masih bisa dipakai pada halaman ini.
    }
    setTheme(next)
  }

  return <label className="theme-picker">
    <SunMoon size={16} aria-hidden="true" /><span className="sr-only">Tema tampilan</span>
    <select value={theme} onChange={event => change(event.target.value as Theme)}>
      <option value="system">Ikuti sistem</option><option value="light">Terang</option><option value="dark">Gelap</option>
    </select>
  </label>
}

function Header() {
  const session = useSession()
  return <header className="top">
    <div className="top-inner">
      <Brand />
      <nav className="public-nav" aria-label="Navigasi utama">
        <NavLink to="/" end>Beranda</NavLink><NavLink to="/acara">Acara</NavLink>
      </nav>
      <div className="header-actions">
        <ThemePicker />
        {session.value ? <NavLink className="header-account" to="/tiket-saya">
          <Avatar user={session.value.user} />Tiket Saya
        </NavLink> : <NavLink className="header-account" to="/masuk">
          <UserRound size={17} aria-hidden="true" />Masuk
        </NavLink>}
      </div>
    </div>
  </header>
}

function PublicLayout() {
  return <div className="public-page"><Outlet /></div>
}

const authPaths = new Set(['/masuk', '/daftar', '/lupa-kata-sandi', '/reset-kata-sandi', '/verifikasi-email'])

function RouteTransition() {
  const location = useLocation()
  const type = useNavigationType()
  const reduced = useReducedMotion()
  const positions = useRef(new Map<string, number>())
  const lastPath = useRef<string>(undefined)
  const main = useRef<HTMLElement>(null)
  const auth = authPaths.has(location.pathname)

  useLayoutEffect(() => {
    const previous = lastPath.current
    lastPath.current = location.pathname
    if (previous !== undefined) {
      const scroll = type === 'POP' ? positions.current.get(location.key) ?? 0 : 0
      window.scrollTo({ top: scroll, behavior: 'instant' })
      const heading = main.current?.querySelector('h1')
      if (heading) heading.focus({ preventScroll: true })
      else main.current?.focus({ preventScroll: true })
    }
    function save() {
      positions.current.set(location.key, window.scrollY)
    }
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
    // Hanya perpindahan halaman yang memindahkan fokus dan posisi gulir.
  }, [location.pathname])

  const mobile = window.matchMedia('(max-width: 640px)').matches
  return <LazyMotion features={domAnimation} strict>
    <m.main className="page-shell" id="konten" ref={main} tabIndex={-1} key={location.pathname}
      initial={reduced || lastPath.current === undefined ? false : { opacity: 0.72, y: auth ? 4 : mobile ? 6 : 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : auth || mobile ? 0.18 : 0.22, ease: [0.2, 0.7, 0.2, 1] }}>
      <Routes location={location}>
        <Route element={<PublicLayout />}>
          <Route index element={<HomePage />} />
          <Route path="/acara" element={<CatalogPage />} />
          <Route path="/acara/:slug" element={<EventPage />} />
        </Route>
        <Route element={<AuthLayout />}>
          <Route path="/masuk" element={<LoginPage />} />
          <Route path="/daftar" element={<RegisterPage />} />
          <Route path="/lupa-kata-sandi" element={<ForgotPage />} />
          <Route path="/reset-kata-sandi" element={<EmailLinkPage />} />
          <Route path="/verifikasi-email" element={<EmailLinkPage verify />} />
        </Route>
        <Route element={<ProtectedLayout />}>
          <Route path="/tiket-saya" element={<TicketsPage />} />
          <Route path="/permintaan" element={<RequestsPage />} />
          <Route path="/riwayat" element={<HistoryPage />} />
          <Route path="/akun" element={<AccountPage />} />
          <Route element={<OrganizerLayout />}>
            <Route path="/penyelenggara" element={<OrganizerHome />} />
            <Route path="/penyelenggara/acara/baru" element={<OrganizerCreate />} />
            <Route path="/penyelenggara/acara/:id" element={<OrganizerManage />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </m.main>
  </LazyMotion>
}

export function App() {
  return <BrowserRouter><AppData>
    <a className="skip-link" href="#konten">Lewati ke konten</a>
    <Header />
    <RouteTransition />
    <footer className="footer"><p>TukarSlot</p><Link to="/acara">Jelajahi acara</Link></footer>
  </AppData></BrowserRouter>
}
