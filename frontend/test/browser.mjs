import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium } from 'playwright-core'
import { databaseUrl, previewDatabaseName } from '../../backend/dist/database.js'
import { demoEmails } from '../../backend/dist/auth.js'
import { databaseState, emailLink, freePort, inboxMessages, issuedTicketState, startApi, startNode, testDatabase } from '../../backend/test/fixture.mjs'

const live = process.argv.includes('--live-demo')
const preview = process.argv.includes('--preview')
const withoutEmail = preview || process.argv.includes('--without-email')
const frontend = fileURLToPath(new URL('../', import.meta.url))
const proofDirectory = process.env.PROOF_DIR
const previewOrigin = preview ? new URL(process.env.APP_ORIGIN) : null
if (previewOrigin && (process.env.APP_STAGE !== 'preview' || previewOrigin.protocol !== 'https:' ||
    !previewOrigin.hostname.endsWith('.vercel.app') || previewOrigin.origin !== process.env.APP_ORIGIN)) {
  throw new Error('Gunakan APP_ORIGIN HTTPS .vercel.app yang sudah diperiksa pada APP_STAGE=preview.')
}
const fixture = live || preview ? null : await testDatabase()
let stopApi, stopVite, browser
let app = previewOrigin?.origin ?? 'http://127.0.0.1:5173'
let scans = 0
const testedWidths = [375, 768, 1440]

function previewHeaders() {
  if (!preview) return {}
  if (process.env.VERCEL_OIDC_TOKEN) {
    return { 'x-vercel-trusted-oidc-idp-token': process.env.VERCEL_OIDC_TOKEN }
  }
  const secret = process.env.TUKARSLOT_PREVIEW_BYPASS_SECRET
  return secret ? { 'x-vercel-protection-bypass': secret } : {}
}

async function newPage(options) {
  const context = await browser.newContext(options)
  const headers = previewHeaders()
  if (Object.keys(headers).length) {
    await context.route(url => url.origin === app, route => route.continue({
      headers: { ...route.request().headers(), ...headers },
    }))
  }
  return context.newPage()
}

function heading(page, name) {
  return page.getByRole('heading', { name, exact: true, level: 1 })
}

async function show(locator) {
  await locator.waitFor({ state: 'visible' })
}

async function direct(page, route, title) {
  const response = await page.goto(app + route)
  assert.equal(response?.status(), 200)
  await show(heading(page, title))
  assert.equal(await page.title(), title + ' · TukarSlot')
}

async function login(page, email, password) {
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Kata sandi', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
}

async function viewport(page, width) {
  await page.setViewportSize({ width, height: width === 375 ? 820 : 900 })
  assert.deepEqual(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), [width, width])
}

async function theme(page, name) {
  await page.getByLabel('Tema tampilan').selectOption(name)
  const actual = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor.replace(/\s/g, ''))
  assert.equal(actual, name === 'dark' ? 'rgb(19,15,32)' : 'rgb(250,244,236)')
}

async function audit(page, label) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const violations = result.violations.map(item => ({
    id: item.id, targets: item.nodes.map(node => ({ target: node.target, summary: node.failureSummary })),
  }))
  assert.deepEqual(violations, [], label)
  scans++
}

async function snapshot(page, file) {
  if (!proofDirectory) return
  await mkdir(proofDirectory, { recursive: true, mode: 0o700 })
  await page.screenshot({ path: join(proofDirectory, file + '.png'), fullPage: true, animations: 'disabled' })
}

async function routes() {
  const page = await newPage({ viewport: { width: 768, height: 460 }, colorScheme: 'dark',
    reducedMotion: 'reduce' })
  await page.goto(app + '/')
  await show(page.getByRole('link', { name: 'Jelajahi acara', exact: true }).first())
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Lewati ke konten')
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'konten')

  await page.getByRole('main').getByRole('link', { name: 'Jelajahi acara', exact: true }).first().click()
  await page.waitForURL(app + '/acara')
  await show(heading(page, 'Katalog acara'))
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Katalog acara')
  await show(page.getByRole('link', { name: 'Lihat detail Pendar Malam' }))
  await page.evaluate(() => {
    window.scrollTo(0, 110)
    window.scrollBeforeDetail = undefined
    document.querySelector('.event-card .text-link')?.addEventListener('click',
      () => { window.scrollBeforeDetail = window.scrollY }, { once: true })
  })
  await page.getByRole('link', { name: 'Lihat detail Pendar Malam' }).click()
  await page.waitForURL(app + '/acara/pendar-malam')
  await show(heading(page, 'Pendar Malam'))
  assert.equal(await page.getByRole('navigation', { name: 'Navigasi utama' }).getByText('Acara').getAttribute('aria-current'), 'page')
  await page.goBack()
  await page.waitForURL(app + '/acara')
  await page.waitForFunction(() => Math.abs(window.scrollY - window.scrollBeforeDetail) < 3)
  assert.ok(await page.evaluate(() => window.scrollBeforeDetail > 0))
  await page.goForward()
  await show(heading(page, 'Pendar Malam'))
  assert.equal(await page.evaluate(() => window.scrollY), 0)

  for (const [path, title] of [
    ['/acara', 'Katalog acara'], ['/acara/pendar-malam', 'Pendar Malam'], ['/masuk', 'Masuk'], ['/daftar', 'Daftar'],
    ['/lupa-kata-sandi', 'Lupa kata sandi'], ['/reset-kata-sandi', 'Atur ulang kata sandi'],
    ['/verifikasi-email', 'Verifikasi email'], ['/rute-tidak-ada', 'Halaman tidak ditemukan'],
  ]) {
    await direct(page, path, title)
    await page.reload()
    await show(heading(page, title))
  }
  await page.goto(app + '/permintaan')
  await page.waitForURL(url => url.pathname === '/masuk')
  assert.equal(new URL(page.url()).searchParams.get('lanjut'), '/permintaan')
  await page.goto(app + '/')
  await page.getByRole('link', { name: 'Tawarkan tiket' }).click()
  await page.waitForURL(url => url.pathname === '/masuk')
  assert.equal(new URL(page.url()).searchParams.get('lanjut'), '/tiket-saya')
  assert.equal(await page.locator('#konten').getByText('A-07', { exact: true }).count(), 0)
  await page.close()
}

async function accountLifecycle() {
  const page = await newPage()
  const email = 'penguji.browser@tukarslot.test'
  const original = 'Sandi-Akun-Browser-01!'
  const replacement = 'Sandi-Baru-Browser-02!'

  await direct(page, '/daftar', 'Daftar')
  await page.getByLabel('Nama', { exact: true }).fill('Akun Browser')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Kata sandi baru', { exact: true }).fill(original)
  await page.getByRole('button', { name: 'Tampilkan kata sandi' }).click()
  assert.equal(await page.getByLabel('Kata sandi baru', { exact: true }).getAttribute('type'), 'text')
  await page.getByRole('button', { name: 'Sembunyikan kata sandi' }).click()
  await page.getByRole('button', { name: 'Daftar', exact: true }).click()
  await show(page.getByText('Permintaan pendaftaran diterima.', { exact: true }))

  async function openFromInbox() {
    const message = (await inboxMessages(fixture.inbox, email))[0]
    const link = emailLink(message)
    await page.goto(link.href).catch(() => { throw new Error('Gagal membuka tautan dari inbox tes.') })
    await page.waitForFunction(() => window.location.hash === '')
    return link
  }

  await openFromInbox()
  await show(heading(page, 'Verifikasi email'))
  await page.getByRole('button', { name: 'Verifikasi alamat email' }).click()
  await show(page.getByText('Email terverifikasi.', { exact: true }))
  await page.getByRole('link', { name: 'Ke halaman Masuk' }).click()
  await login(page, email, original)
  await page.waitForURL(app + '/tiket-saya')
  await show(page.getByText('Anda belum memegang tiket.', { exact: true }))

  const recovery = await newPage()
  await direct(recovery, '/lupa-kata-sandi', 'Lupa kata sandi')
  await recovery.getByLabel('Email', { exact: true }).fill(email)
  await recovery.getByRole('button', { name: 'Kirim tautan pemulihan' }).click()
  await show(recovery.getByText('Permintaan diterima.', { exact: true }))
  const resetLink = await openFromInbox()
  await show(heading(page, 'Atur ulang kata sandi'))
  await page.getByLabel('Kata sandi baru', { exact: true }).fill(replacement)
  await page.getByRole('button', { name: 'Simpan kata sandi baru' }).click()
  await show(page.getByText('Kata sandi diperbarui.', { exact: false }))

  await recovery.goto(resetLink.href).catch(() => { throw new Error('Gagal membuka kembali tautan tes.') })
  await show(recovery.getByText('Tautan ini sudah dipakai.', { exact: true }))
  await direct(page, '/masuk?lanjut=%2F%2Funrelated.test', 'Masuk')
  await login(page, email, original)
  await show(page.getByText('Email atau kata sandi salah.', { exact: true }))
  await login(page, email, replacement)
  await page.waitForURL(app + '/tiket-saya')
  await page.close()
  await recovery.close()
}

async function transfer(databaseUrl) {
  const seller = await newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
  const buyer = await newPage({ viewport: { width: 375, height: 820 }, isMobile: true, hasTouch: true,
    colorScheme: 'light', reducedMotion: 'reduce' })
  const visitor = await newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })

  await seller.goto(app + '/tiket-saya')
  await seller.waitForURL(url => url.pathname === '/masuk')
  assert.equal(new URL(seller.url()).searchParams.get('lanjut'), '/tiket-saya')
  await login(seller, demoEmails.seller, process.env.DEMO_SELLER_PASSWORD)
  await seller.waitForURL(app + '/tiket-saya')
  if (preview) {
    const cookies = await seller.context().cookies(app)
    const session = cookies.find(cookie => cookie.name === '__Host-tukarslot_session')
    assert.ok(session?.secure && session.httpOnly, 'Cookie sesi HTTPS harus Secure dan HttpOnly.')
    assert.equal(session.sameSite, 'Lax')
    assert.equal(session.domain, previewOrigin.hostname)
    assert.equal(session.path, '/')
  }
  await show(seller.getByText('Kursi A-07', { exact: true }))
  await seller.getByLabel('Harga penawaran (Rp)', { exact: true }).fill('150000')
  await seller.getByRole('button', { name: 'Tawarkan tiket' }).click()
  await show(seller.getByText('Penawaran dibuka.', { exact: true }))

  await visitor.goto(app + '/')
  await show(visitor.getByRole('heading', { name: 'Pendar Malam', exact: true }))
  await visitor.getByRole('link', { name: 'Jelajahi acara', exact: true }).first().click()
  await show(heading(visitor, 'Katalog acara'))
  await show(visitor.getByText('Penjualan awal habis', { exact: true }))
  await show(visitor.getByText('Tiket ekstra tersedia', { exact: true }))
  if (!live) {
    await direct(visitor, '/acara/pendar-malam', 'Pendar Malam')
    await theme(visitor, 'light')
    await snapshot(visitor, '02-detail-terang-1440')
  }

  await direct(buyer, '/acara/pendar-malam', 'Pendar Malam')
  assert.match(await buyer.getByText(/Rp.*150[.]000/).innerText(), /150[.]000/)
  await buyer.getByRole('link', { name: 'Ajukan pengalihan' }).click()
  await buyer.waitForURL(url => url.pathname === '/masuk')
  assert.equal(new URL(buyer.url()).searchParams.get('lanjut'), '/acara/pendar-malam')
  await theme(buyer, 'light')
  await snapshot(buyer, '03-masuk-terang-375')
  await login(buyer, demoEmails.buyer, process.env.DEMO_BUYER_PASSWORD)
  await buyer.waitForURL(app + '/acara/pendar-malam')
  await show(buyer.getByRole('button', { name: 'Ajukan pengalihan' }))
  assert.equal((await databaseState(databaseUrl)).pending, 0, 'Login hanya mengembalikan tujuan.')
  await buyer.getByRole('button', { name: 'Ajukan pengalihan' }).click()
  await show(buyer.getByText('Permintaan pengalihan dikirim.', { exact: true }))
  await show(buyer.getByText('Menunggu persetujuan', { exact: true }))

  await direct(seller, '/permintaan', 'Permintaan')
  await seller.getByRole('button', { name: 'Setujui', exact: true }).click()
  await show(seller.getByText('Tiket dialihkan.', { exact: true }))
  await direct(seller, '/riwayat', 'Riwayat')
  await show(seller.getByText('Dialihkan kepada Pembeli Demo', { exact: true }))
  await direct(seller, '/tiket-saya', 'Tiket Saya')
  await show(seller.getByText('Anda belum memegang tiket.', { exact: true }))

  await direct(buyer, '/tiket-saya', 'Tiket Saya')
  await buyer.reload()
  await show(buyer.getByText('Kursi A-07', { exact: true }))
  assert.equal(await buyer.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true)
  await direct(buyer, '/riwayat', 'Riwayat')
  await show(buyer.getByText('Diterima dari Penjual Demo', { exact: true }))
  await direct(buyer, '/akun', 'Akun')
  await show(buyer.getByText(demoEmails.buyer, { exact: true }))
  assert.equal(await buyer.getByText(demoEmails.seller, { exact: true }).count(), 0)
  await direct(buyer, '/permintaan', 'Permintaan')
  await buyer.reload()
  await show(buyer.getByText('Tiket dialihkan', { exact: true }))
  assert.deepEqual(await databaseState(databaseUrl), {
    seatCode: 'A-07', holder: demoEmails.buyer, transfers: 1, open: 0, pending: 0,
  })
  return { buyer, visitor }
}

async function responsive({ buyer, visitor }) {
  for (const width of testedWidths) {
    await viewport(visitor, width)
    await viewport(buyer, width)
    for (const mode of ['dark', 'light']) {
      await visitor.goto(app + '/')
      await show(visitor.getByRole('heading', { name: 'Pendar Malam', exact: true }))
      await theme(visitor, mode)
      await viewport(visitor, width)
      await audit(visitor, 'Beranda ' + width + ' ' + mode)
      if (width === 1440 && mode === 'dark') await snapshot(visitor, '01-beranda-gelap-1440')
      await direct(visitor, '/acara/pendar-malam', 'Pendar Malam')
      await show(visitor.getByText('Tiket dialihkan', { exact: true }))
      await viewport(visitor, width)
      await audit(visitor, 'Detail ' + width + ' ' + mode)
      await direct(visitor, '/masuk', 'Masuk')
      await viewport(visitor, width)
      await audit(visitor, 'Masuk ' + width + ' ' + mode)
      await direct(buyer, '/tiket-saya', 'Tiket Saya')
      await theme(buyer, mode)
      await show(buyer.getByText('Kursi A-07', { exact: true }))
      await viewport(buyer, width)
      await audit(buyer, 'Tiket Saya ' + width + ' ' + mode)
      if (width === 1440 && mode === 'dark') await snapshot(buyer, '04-tiket-saya-gelap-1440')
    }
  }
  await visitor.reload()
  assert.equal(await visitor.getByLabel('Tema tampilan').inputValue(), 'light')
  await visitor.getByLabel('Tema tampilan').selectOption('system')
  await visitor.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  assert.equal(await visitor.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), 'rgb(19, 15, 32)')
  await visitor.goto(app + '/')
  assert.equal(await visitor.locator('.hero-stage .stage-arch').evaluate(node => getComputedStyle(node).animationName), 'none')
  await visitor.getByRole('main').getByRole('link', { name: 'Jelajahi acara', exact: true }).click()
  assert.equal(await visitor.getByRole('main').evaluate(node => getComputedStyle(node).transform), 'none')
}


async function organizerFlow(connection) {
  const host = await newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
  const visitor = await newPage({ viewport: { width: 1440, height: 900 } })
  const attendee = await newPage({ viewport: { width: 375, height: 820 }, isMobile: true, hasTouch: true,
    colorScheme: 'light', reducedMotion: 'reduce' })
  const name = 'Langit Senja'

  await host.goto(app + '/penyelenggara')
  await host.waitForURL(url => url.pathname === '/masuk')
  assert.equal(new URL(host.url()).searchParams.get('lanjut'), '/penyelenggara')
  await login(host, demoEmails.organizer, process.env.DEMO_ORGANIZER_PASSWORD)
  await host.waitForURL(app + '/penyelenggara')
  await show(heading(host, 'Penyelenggara'))
  await show(host.getByRole('heading', { name: 'Pendar Malam' }))
  await viewport(host, 1440)
  await audit(host, 'Dashboard penyelenggara desktop gelap')
  await snapshot(host, '05-penyelenggara-gelap-1440')
  await host.getByRole('link', { name: 'Buat acara' }).focus()
  await host.keyboard.press('Enter')
  await show(heading(host, 'Buat acara'))
  assert.equal(await host.evaluate(() => document.activeElement.textContent), 'Buat acara')
  await host.getByLabel('Judul acara').fill(name)
  await host.getByLabel('Lokasi').fill('Surabaya')
  await host.getByLabel('Tanggal dan jam (WIB)').fill('2027-06-12T19:30')
  await host.getByLabel('Deskripsi singkat').fill('Konser fiktif dengan musik independen.')
  await audit(host, 'Form draf desktop gelap')
  await host.getByRole('button', { name: 'Simpan draf' }).click()
  await host.waitForURL(url => /^\/penyelenggara\/acara\/\d+$/.test(url.pathname))
  await show(heading(host, name))
  await show(host.getByText('Draf', { exact: true }))
  const manage = new URL(host.url()).pathname
  await host.reload()
  await show(heading(host, name))
  assert.equal(await host.getByLabel('Tanggal dan jam (WIB)').inputValue(), '2027-06-12T19:30')
  await host.getByLabel('Lokasi').fill('Bandung')
  assert.equal(await host.getByRole('button', { name: 'Terbitkan acara' }).isDisabled(), true)
  await host.getByRole('button', { name: 'Simpan perubahan' }).click()
  await show(host.getByText('Perubahan disimpan.', { exact: true }))

  await direct(visitor, '/acara', 'Katalog acara')
  await show(visitor.getByRole('heading', { name: 'Pendar Malam' }))
  assert.equal(await visitor.getByRole('heading', { name }).count(), 0)
  await host.getByRole('button', { name: 'Terbitkan acara' }).click()
  await show(host.getByText('Terbit', { exact: true }))
  await visitor.reload()
  await visitor.getByRole('link', { name: 'Lihat detail ' + name }).click()
  await show(heading(visitor, name))
  await show(visitor.getByText('Bandung', { exact: true }))
  await show(visitor.getByText('Belum ada tiket ekstra yang ditawarkan.', { exact: true }))
  const concert = new URL(visitor.url()).pathname

  await viewport(host, 375)
  await theme(host, 'light')
  await audit(host, 'Penerbitan tiket mobile terang')
  await snapshot(host, '06-penerbitan-terang-375')
  await host.getByLabel('Email penerima').fill(demoEmails.buyer)
  await host.getByLabel('Kode tiket').fill(' b-03 ')
  await host.getByRole('button', { name: 'Terbitkan tiket', exact: true }).click()
  await show(host.getByText('Tiket B-03 diterbitkan.', { exact: true }))

  await attendee.goto(app + manage)
  await attendee.waitForURL(url => url.pathname === '/masuk')
  assert.equal(new URL(attendee.url()).searchParams.get('lanjut'), manage)
  await login(attendee, demoEmails.buyer, process.env.DEMO_BUYER_PASSWORD)
  await attendee.waitForURL(app + manage)
  await show(heading(attendee, 'Akses penyelenggara'))
  await attendee.getByRole('main').getByRole('link', { name: 'Buka Tiket Saya' }).click()
  await show(attendee.getByText('Kursi B-03', { exact: true }))
  assert.equal(await attendee.locator('main').evaluate(node => getComputedStyle(node).transform), 'none')
  await attendee.reload()
  const issued = attendee.locator('article').filter({ hasText: 'Kursi B-03' })
  await show(issued.getByRole('heading', { name }))
  await viewport(attendee, 375)
  await audit(attendee, 'Tiket B-03 mobile terang')
  await issued.getByLabel('Harga penawaran (Rp)').fill('150000')
  await issued.getByRole('button', { name: 'Tawarkan tiket' }).click()
  await show(issued.getByText('Sedang ditawarkan', { exact: true }))
  await direct(visitor, concert, name)
  await show(visitor.getByRole('heading', { name: 'B-03', exact: true }))
  await show(visitor.getByText('Tersedia', { exact: true }))
  await snapshot(attendee, '07-b03-terang-375')

  const stored = await issuedTicketState(connection, concert.split('/').at(-1))
  assert.deepEqual(stored, [{ status: 'published', seatCode: 'B-03', holder: demoEmails.buyer, priceRupiah: 150000 }])
  console.log('Chromium R2: draf tersembunyi → acara terbit → B-03 diterbitkan → Tiket Saya setelah reload → penawaran publik, lulus.')
  console.log('PostgreSQL R2:', JSON.stringify(stored))
  await Promise.all([host.close(), visitor.close(), attendee.close()])
}

async function logout(buyer) {
  await direct(buyer, '/akun', 'Akun')
  await buyer.getByRole('button', { name: 'Keluar' }).click()
  await buyer.waitForURL(url => url.pathname === '/masuk')
  if (preview) {
    assert.ok(!(await buyer.context().cookies(app)).some(cookie => cookie.name === '__Host-tukarslot_session'))
  }
  await buyer.goto(app + '/riwayat')
  await buyer.waitForURL(url => url.pathname === '/masuk')
  const session = await buyer.evaluate(async () => (await fetch('/api/session')).json())
  assert.equal(session, null)
}

async function checkNoEmail() {
  const page = await newPage()
  for (const [path, title] of [
    ['/daftar', 'Daftar'], ['/lupa-kata-sandi', 'Lupa kata sandi'], ['/verifikasi-email', 'Verifikasi email'],
  ]) {
    await direct(page, path, title)
    await show(page.getByText('Pengiriman email belum aktif.', { exact: false }))
    assert.equal(await page.locator('main form').count(), 0)
  }
  const capabilities = await page.evaluate(async () => {
    const response = await fetch('/api/auth/capabilities')
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() }
  })
  assert.equal(capabilities.status, 200)
  assert.match(capabilities.cache, /no-store/)
  assert.deepEqual(capabilities.body, { emailDelivery: false })
  const headers = { 'Content-Type': 'application/json', ...previewHeaders() }
  const wrongOrigin = await page.request.post(app + '/api/login', {
    headers: { ...headers, Origin: 'https://invalid.example' },
    data: {},
  })
  assert.equal(wrongOrigin.status(), 403)
  for (const endpoint of ['/api/register', '/api/password/forgot', '/api/email/resend']) {
    const disabled = await page.request.post(app + endpoint, {
      headers: { ...headers, Origin: app }, data: { email: 'fixture@tukarslot.test' },
    })
    assert.equal(disabled.status(), 503)
    assert.equal(Object.keys(await disabled.json()).join(','), 'error')
  }
  await page.close()
}

try {
  if (fixture) {
    const frontendPort = await freePort()
    const apiPort = await freePort()
    app = 'http://127.0.0.1:' + frontendPort
    stopApi = await startApi(fixture.url, apiPort, app, withoutEmail ? undefined : fixture.inbox)
    stopVite = await startNode(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port',
      String(frontendPort), '--strictPort'], frontend, { API_PORT: String(apiPort) }, app + '/api/health')
  }

  const connection = fixture?.url ?? databaseUrl(process.env.DATABASE_URL, 'pooled', preview)
  if (preview) previewDatabaseName(connection)
  assert.deepEqual(await databaseState(connection), {
    seatCode: 'A-07', holder: demoEmails.seller, transfers: 0, open: 0, pending: 0,
  }, 'Fixture awal memerlukan A-07 di akun penjual.')

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  if (fixture && !withoutEmail) {
    await routes()
    await accountLifecycle()
    console.log('Rute langsung, refresh, Back/Forward, fokus keyboard, registrasi, verifikasi dan reset via inbox: lulus.')
  }
  if (withoutEmail) await checkNoEmail()
  const sessions = await transfer(connection)
  if (fixture && !withoutEmail) await responsive(sessions)
  if (fixture && !withoutEmail) await organizerFlow(connection)
  if (fixture || preview) await logout(sessions.buyer)
  console.log('Chromium: katalog → A-07 → Masuk → pengajuan → persetujuan → reload, lulus.')
  console.log('PostgreSQL:', JSON.stringify(await databaseState(connection)))
  if (fixture && !withoutEmail) console.log('Axe WCAG A/AA:', scans, 'pemeriksaan pada 375, 768, dan 1440 px dalam dua tema, 0 pelanggaran.')
  if (withoutEmail) console.log(preview
    ? 'Vercel Preview ↔ Neon: cookie HTTPS, origin, logout dan email nonaktif lulus.'
    : 'Preview lokal terisolasi: origin, logout dan email nonaktif lulus.')
  if (live) console.log('Pengalihan tersimpan di database demo lokal.')
} finally {
  await browser?.close()
  await stopVite?.()
  await stopApi?.()
  await fixture?.close()
}
