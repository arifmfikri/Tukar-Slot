# 🎟️ TukarSlot

TukarSlot adalah marketplace tiket ekstra berbasis acara. Ketika penonton berhalangan hadir, pemegang tiket dapat menawarkan tiketnya dan menyetujui permintaan pengalihan dari penonton lain.

## 📖 Deskripsi Proyek

Demo menampilkan Pendar Malam, konser fiktif di Bandung dengan penjualan awal yang sudah habis. Pengunjung dapat melihat katalog dan tiket ekstra secara publik. Penjual dan pembeli masuk dengan akun email terpisah. PostgreSQL menyimpan satu pemegang aktif untuk kursi A-07 dan riwayat pengalihannya.

Harga rupiah adalah harga penawaran. Versi ini mencatat permintaan dan pengalihan tiket. Pembayaran, validasi akses di venue, dan penerbitan tiket melalui UI berada di luar cakupan demo.

## ✨ Fitur Utama

- Beranda, katalog acara, serta detail Pendar Malam dengan status penjualan awal dan tiket ekstra yang terpisah.
- Tiket Saya untuk membuka penawaran, membaca permintaan, dan melihat riwayat.
- Satu permintaan aktif per penawaran. Pembeli dapat menarik permintaan dan penjual dapat menolak. Keduanya membuka kembali penawaran.
- Persetujuan penjual memperbarui pemegang, menutup penawaran, dan menyimpan satu riwayat yang terlihat oleh kedua akun dalam satu transaksi PostgreSQL.

## 📁 Struktur Folder

```text
Tukar-Slot/
├── backend/
│   ├── .env.example       # Contoh konfigurasi API dan database
│   ├── migrations/       # Tabel, relasi, dan constraint PostgreSQL
│   ├── src/              # REST API, sesi, migrasi, seed, dan transaksi
│   └── test/             # Tes API pada database pengujian
├── frontend/
│   ├── public/           # Lisensi font
│   ├── src/              # UI React, aset, dan klien API
│   ├── test/             # Alur Chromium
│   └── vite.config.ts    # Proxy API lokal
└── docs/
    ├── ASSETS.md         # Sumber dan lisensi visual
    └── MVP.md            # Cakupan web dan aturan pengalihan
```

Ilustrasi panggung dibuat dengan CSS. Sumber Bricolage Grotesque dan Inter tercatat di [Aset visual](docs/ASSETS.md). Implementasi Foundry dan Anvil sebelumnya dapat dibuka dari checkpoint lokal `87d40b9` pada branch `tahap-5a-beranda`.

## 🛠️ Requirements

| Alat atau library | Versi yang dipakai di Kali |
| --- | --- |
| Node.js dan npm | 24.22.3 dan 11.19.1 |
| PostgreSQL | 18.7 |
| React, TypeScript, dan Vite | 19.3.1, 5.9.3, dan 7.3.8 |
| Express dan pg | 5.3.0 dan 8.23.1 |
| Chromium dan Playwright Core | 156.0.8078.79 dan 1.65.2 |

## 🚀 Cara Menjalankan Secara Lokal

### 1. Siapkan database dan akun demo

Gunakan PostgreSQL lokal dengan dua database khusus. Apabila server dan akses lokal sudah dikonfigurasi, buat database kosong dari shell.

```bash
createdb tukarslot
createdb tukarslot_test
cd backend
cp .env.example .env
```

Isi `DATABASE_URL` dan `TEST_DATABASE_URL` sesuai koneksi Anda. Database pengujian harus berakhiran `_test`. Isi tiga variabel `DEMO_*_PASSWORD` dengan kata sandi demo yang berbeda, minimal 12 karakter dan maksimal 128 byte. Simpan `.env` secara lokal. Di perangkat Kali yang dipakai untuk checkpoint R1, kedua database dan `backend/.env` sudah disiapkan dan PostgreSQL menggunakan soket Unix di `cache/r1-postgres/socket` pada port 55432.

```bash
npm ci
npm run build
npm run db:migrate
npm run db:seed
npm start
```

Migrasi mencatat berkas yang sudah diterapkan. Seed membuat acara dan A-07 jika belum ada serta memperbarui hash kata sandi akun demo dari konfigurasi lokal. Seed mempertahankan pemegang, penawaran, dan riwayat yang sudah tercatat. Akun panitia menerbitkan tiket melalui seed.

Jika PostgreSQL demo Kali berhenti, jalankan kembali dari root proyek menggunakan direktori data yang sudah ada.

```bash
/usr/lib/postgresql/18/bin/pg_ctl -D cache/r1-postgres/data \
  -l cache/r1-postgres/server.log \
  -o "-h '' -p 55432 -k '/home/noirfang/Documents/Tukar-Slot/cache/r1-postgres/socket'" -w start
```

### 2. Jalankan frontend

Di terminal kedua, dari root proyek.

```bash
cd frontend
npm ci
npm run dev -- --port 5173
```

Buka `http://127.0.0.1:5173/`. Vite meneruskan `/api` ke Express di `127.0.0.1:3001`. Jika port diubah, cocokkan `APP_ORIGIN` pada API dan `API_PORT` pada proses Vite. Untuk deployment HTTPS, sajikan frontend serta `/api` pada origin yang sama, set `APP_ORIGIN` ke URL HTTPS, dan jalankan API dengan `NODE_ENV=production`. Cookie sesi menggunakan HttpOnly dan SameSite=Lax serta Secure pada origin HTTPS.

### 3. Skenario demo dua akun

Pada fixture baru, gunakan dua profil browser terpisah atau satu jendela biasa dan satu jendela privat.

1. Masuk sebagai `penjual@tukarslot.test` dengan nilai `DEMO_SELLER_PASSWORD` dari `backend/.env`. Buka **Tiket Saya**, isi harga penawaran, lalu pilih **Tawarkan A-07**.
2. Masuk sebagai `pembeli@tukarslot.test` dengan nilai `DEMO_BUYER_PASSWORD`. Buka **Katalog → Pendar Malam → A-07**, lalu pilih **Ajukan pengalihan**. Status berubah menjadi **Menunggu persetujuan**.
3. Pada akun penjual, buka **Tiket Saya** dan klik **Segarkan akun**, lalu **Setujui** pada permintaan A-07.
4. Muat ulang halaman pembeli, lalu periksa A-07 dan **Riwayat pengalihan**. Pada akun penjual, A-07 hilang dari daftar tiket yang dipegang dan riwayat mencatat tujuan pengalihan.

Untuk mengulang dari fixture awal, gunakan database demo baru atau tes browser terisolasi. Database demo yang berjalan pada checkpoint R1 sudah menyimpan pengalihan ke akun pembeli.

## 🧪 Pengujian

Perintah berikut dijalankan dari root di Kali pada branch `pivot/pasar-tiket-web`.

```bash
npm --prefix backend run db:migrate
npm --prefix backend run db:seed
npm --prefix backend run db:migrate -- --test
npm --prefix backend run db:seed -- --test
npm --prefix backend run build
npm --prefix frontend run build
npm --prefix backend test
npm --prefix frontend run test:browser
npm --prefix frontend run test:browser -- --live-demo
npm --prefix backend audit
npm --prefix frontend audit
```

- Migrasi dan seed lulus pada database kosong. Menjalankan ulang migrasi dan seed mempertahankan pemegang hasil pengalihan.
- Build TypeScript API dan build Vite lulus. Bundle JavaScript 239,28 kB (74,86 kB gzip). Vite mencatat peringatan direktif `use client` dari Lucide.
- Audit npm untuk API dan frontend melaporkan 0 kerentanan.
- Tes API lulus untuk dua pemohon bersamaan, akses objek oleh akun lain, CSRF, listing dan pengajuan berulang, penolakan, penarikan, dan dua persetujuan yang hanya mencatat satu pengalihan. Tes API dan tes Chromium standar memakai skema sementara di database tes.
- Chromium lulus pada **1440 px** dan **375 px**. Pengunjung dapat membaca penawaran tanpa akun. Alur uji mencakup navigasi keyboard, reduced motion, lebar halaman, penawaran, pengajuan, persetujuan, dan pemuatan ulang sesi pembeli.

## 🎬 Demo Aplikasi

Buka `http://127.0.0.1:5173/` pada perangkat Kali. Pengujian Chromium pada database demo dimulai dengan A-07 dipegang `penjual@tukarslot.test` dan memakai harga penawaran Rp150.000. Setelah persetujuan dan muat ulang, UI dan PostgreSQL memperlihatkan pemegang `pembeli@tukarslot.test`, penawaran ditutup, nol permintaan aktif, dan tepat satu baris riwayat pengalihan.
