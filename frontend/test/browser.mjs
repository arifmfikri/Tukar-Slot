import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { demoEmails } from '../../backend/dist/auth.js'
import { databaseState, freePort, startApi, startNode, testDatabase } from '../../backend/test/fixture.mjs'

const live = process.argv.includes('--live-demo')
const frontend = fileURLToPath(new URL('../', import.meta.url))
const demoUrl = 'http://127.0.0.1:5173'
const fixture = live ? null : await testDatabase()
let stopApi, stopVite, browser
const buyerEmail = demoEmails.buyer
const sellerEmail = demoEmails.seller

async function visible(locator) {
  await locator.waitFor({ state: 'visible' })
}

async function login(page, email, password) {
  await page.locator('header').getByRole('link', { name: 'Masuk' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Kata sandi').fill(password)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await visible(page.getByRole('heading', { name: 'Tiket Saya' }))
}

async function checkWidth(page, width) {
  assert.deepEqual(await page.evaluate(() => ({
    viewport: window.innerWidth, scroll: document.documentElement.scrollWidth,
  })), { viewport: width, scroll: width })
}

async function browse(page, url, width) {
  await page.goto(url)
  await visible(page.getByRole('heading', { name: 'Pendar Malam' }).first())
  await page.getByRole('link', { name: 'Jelajahi acara' }).click()
  assert.equal(new URL(page.url()).hash, '#katalog')
  const card = page.locator('#katalog')
  await visible(card.getByText('Penjualan awal habis'))
  await card.getByRole('link', { name: 'Lihat detail Pendar Malam' }).click()
  assert.equal(new URL(page.url()).hash, '#detail')
  await visible(page.getByRole('heading', { name: 'Tiket ekstra', exact: true }))
  await checkWidth(page, width)
}

try {
  let url = demoUrl
  const databaseUrl = fixture?.url ?? process.env.DATABASE_URL
  if (fixture) {
    const frontendPort = await freePort()
    const apiPort = await freePort()
    url = 'http://127.0.0.1:' + frontendPort
    stopApi = await startApi(databaseUrl, apiPort, url)
    stopVite = await startNode(['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port',
      String(frontendPort), '--strictPort'], frontend, { API_PORT: String(apiPort) }, url + '/api/health')
  }

  assert.deepEqual(await databaseState(databaseUrl), {
    seatCode: 'A-07', holder: sellerEmail, transfers: 0, open: 0, pending: 0,
  }, 'Alur lengkap memerlukan fixture awal A-07 di penjual.')

  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const seller = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const buyer = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true,
    reducedMotion: 'reduce' })
  const visitor = await browser.newPage({ viewport: { width: 1440, height: 900 } })

  await visitor.goto(url)
  await visitor.keyboard.press('Tab')
  assert.equal(await visitor.evaluate(() => document.activeElement?.textContent), 'Lewati ke katalog')
  await visitor.keyboard.press('Enter')
  assert.equal(new URL(visitor.url()).hash, '#katalog')

  await browse(seller, url, 1440)
  await visible(seller.getByText('Belum ada tiket ekstra yang ditawarkan.'))
  await login(seller, sellerEmail, process.env.DEMO_SELLER_PASSWORD)
  await seller.getByLabel('Harga penawaran (Rp)').fill('150000')
  await seller.getByRole('button', { name: 'Tawarkan A-07' }).click()
  await visible(seller.getByText('Penawaran dibuka.', { exact: true }))
  await browse(visitor, url, 1440)
  await visible(visitor.locator('#detail').getByText('Tersedia', { exact: true }))
  await visible(visitor.getByRole('link', { name: 'Masuk untuk mengajukan' }))
  assert.match(await visitor.locator('#detail').getByText(/Rp.*150[.]000/).innerText(), /150[.]000/)

  await browse(buyer, url, 375)
  assert.equal(await buyer.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true)
  await buyer.getByRole('link', { name: 'Masuk untuk mengajukan' }).click()
  await buyer.getByLabel('Email').fill(buyerEmail)
  await buyer.getByLabel('Kata sandi').fill(process.env.DEMO_BUYER_PASSWORD)
  await buyer.getByRole('button', { name: 'Masuk', exact: true }).click()
  await buyer.getByRole('button', { name: 'Ajukan pengalihan' }).click()
  await visible(buyer.getByText('Permintaan pengalihan dikirim.'))
  await visible(buyer.locator('#detail').getByText('Menunggu persetujuan', { exact: true }))
  await checkWidth(buyer, 375)

  await seller.getByRole('button', { name: 'Segarkan akun' }).click()
  await visible(seller.getByRole('button', { name: 'Setujui', exact: true }))
  await seller.getByRole('button', { name: 'Setujui', exact: true }).click()
  await visible(seller.getByText('Tiket dialihkan.', { exact: true }))
  await visible(seller.getByText('Dialihkan kepada Pembeli Demo'))
  await visible(seller.getByText('Anda belum memegang tiket.'))

  await buyer.reload()
  const owned = buyer.getByRole('region', { name: 'Tiket yang Anda pegang' })
  await visible(owned.getByText('A-07 · Pendar Malam', { exact: true }))
  await visible(buyer.getByText('Diterima dari Penjual Demo'))
  await visible(buyer.locator('#detail').getByText('Tiket dialihkan', { exact: true }))
  await checkWidth(buyer, 375)
  await checkWidth(seller, 1440)
  const after = await databaseState(databaseUrl)
  assert.deepEqual(after, { seatCode: 'A-07', holder: buyerEmail, transfers: 1, open: 0, pending: 0 })
  console.log('Chromium 1440 px dan 375 px: listing → pengajuan → persetujuan → muat ulang, lulus.')
  console.log('PostgreSQL:', JSON.stringify(after))
  console.log(live ? 'Pengalihan tersimpan di database demo.' : 'Pengalihan diuji di skema PostgreSQL terisolasi.')
} finally {
  await browser?.close()
  await stopVite?.()
  await stopApi?.()
  await fixture?.close()
}
