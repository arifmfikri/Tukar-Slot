# 🎟️ TukarSlot

TukarSlot adalah marketplace tiket ekstra berbasis acara. Pemegang tiket bisa menawarkan tiket yang tidak terpakai, lalu menyetujui permintaan pengalihan dari penonton lain.

## 📖 Deskripsi Proyek

Demo menampilkan **Pendar Malam**, konser fiktif di Bandung, dan kursi **A-07**. Pengunjung bisa membaca katalog dan penawaran. Status penjualan awal dan ketersediaan tiket ekstra ditampilkan terpisah. Harga Rp150.000 dalam demo adalah harga penawaran. Persetujuan mencatat pengalihan tiket, dan versi ini belum memproses pembayaran.

## ✨ Fitur Utama

- Beranda, katalog, dan halaman detail acara dengan status langsung dari API.
- Masuk, daftar, verifikasi email, dan pemulihan kata sandi. Halaman akun membutuhkan sesi aktif.
- **Tiket Saya**, **Permintaan**, **Riwayat**, serta **Akun**. Login dari aksi publik mengembalikan pengguna ke tujuan internal agar pengguna dapat meninjau dan melakukan aksinya sendiri.
- Satu reservasi aktif per penawaran. Penolakan atau penarikan membuka kembali penawaran. Persetujuan memperbarui pemegang, menutup penawaran, dan mencatat riwayat kedua pihak dalam satu transaksi PostgreSQL.
- **Penyelenggara** dapat menyunting draf, menerbitkan acara ke katalog, dan menerbitkan tiket ke email peserta terverifikasi. Kode tiket unik per acara.
- Frost UI dengan tema Terang, Gelap, atau Ikuti sistem. Gerak rute menghormati pengaturan reduced motion.

## 📁 Struktur Folder

```text
Tukar-Slot/
├── frontend/
│   ├── src/             # React Router, Motion, Frost UI, dan klien API
│   ├── test/            # Chromium dan axe
│   ├── vite.config.ts   # Proxy /api untuk pengembangan dan preview lokal
│   └── vercel.mjs       # Rewrite API dan fallback SPA
├── backend/
│   ├── src/             # Express, sesi, rate limit, dan adaptor email
│   ├── migrations/      # Skema R1, siklus akun, dan dashboard R2
│   ├── test/            # Tes API dengan database dan inbox sintetis
│   ├── .env.example
│   └── vercel.json      # Proyek Express di Vercel
└── docs/
    ├── ASSETS.md        # Sumber dan lisensi aset
    └── MVP.md           # Peran, batas, dan kriteria penerimaan
```

Ilustrasi panggung dan avatar motif tiket dirender dengan CSS. Aset serta lisensi font dicatat di [Aset visual](docs/ASSETS.md). R2 dikerjakan di `feat/r2-penyelenggara` dari checkpoint Preview R1 `2ac136f` pada `pivot/r1-routes-frost-neon`.

## 🛠️ Requirements

| Alat | Versi di Kali |
| --- | --- |
| Node.js dan npm | 24.22.3 dan 11.19.1 |
| PostgreSQL lokal | 18.7 |
| React, TypeScript, dan Vite | 19.3.1, 5.9.3, dan 7.3.8 |
| React Router dan Motion | 7.18.7 dan 15.0.2 |
| Express dan pg | 5.3.0 dan 8.23.1 |
| Chromium, Playwright Core, dan axe | 156.0.8078.79, 1.65.2, dan 4.14.1 |

## 🚀 Cara Menjalankan Secara Lokal

### 1. Siapkan PostgreSQL dan akun demo

Buat database pengembangan dan tes yang berbeda. Jalankan dari root proyek dengan akses PostgreSQL lokal yang sesuai.

```bash
createdb tukarslot_routes_dev
createdb tukarslot_routes_test
cd backend
cp .env.example .env.routes.local
```

Isi `DATABASE_URL` dan `DATABASE_URL_UNPOOLED` untuk database pengembangan serta `TEST_DATABASE_URL` dan `TEST_DATABASE_URL_UNPOOLED` untuk tes. Kedua URL dalam satu pasangan menunjuk database yang sama. Pada PostgreSQL lokal, nilai pooled dan direct boleh sama. Seed memerlukan `APP_STAGE=development` dan nama database `_dev`, atau target `_test` untuk pengujian. Siapkan tiga kata sandi demo unik di `.env.routes.local`, minimal 12 karakter dan maksimal 128 byte.

```bash
npm ci
npm run build
npm run db:migrate
npm run db:seed
npm start
```

Di Kali, database revisi memakai soket Unix PostgreSQL di `cache/r1-postgres/socket` pada port 55432. Database `tukarslot` dan `tukarslot_test` dari R1 tetap tersimpan, dan revisi memakai konfigurasi lokal terpisah. Jika cluster Kali berhenti, jalankan kembali dari root proyek dengan direktori data yang sudah ada.

```bash
/usr/lib/postgresql/18/bin/pg_ctl -D cache/r1-postgres/data \
  -l cache/r1-postgres/server.log \
  -o "-h '' -p 55432 -k '/home/noirfang/Documents/Tukar-Slot/cache/r1-postgres/socket'" -w start
```

### 2. Jalankan web dan inbox pengembangan

Di terminal kedua, dari root proyek.

```bash
cd frontend
npm ci
npm run dev -- --port 5173
```

Buka [TukarSlot lokal](http://127.0.0.1:5173/). Vite meneruskan `/api` ke `127.0.0.1:3003`. Jika port diubah, sesuaikan `APP_ORIGIN` di backend dan `API_PORT` pada Vite. Cookie sesi menggunakan HttpOnly, SameSite=Lax, dan host-only. Pada origin HTTPS, backend memakai awalan `__Host-` dan atribut Secure.

Gunakan `MAIL_TRANSPORT=inbox` untuk registrasi dan pemulihan di origin loopback. Berkas pesan berada di `MAIL_INBOX_DIR` dan dapat dibaca secara lokal untuk membuka tautan tes. Simpan folder inbox di `cache/`. Tautan dalam email membawa token melalui fragmen URL, dan aplikasi menghapus fragmen setelah dibuka. Buka kembali tautan dari email jika halaman verifikasi atau reset yang belum diselesaikan dimuat ulang.

### 3. Skenario demo dua akun

Gunakan dua profil browser terpisah atau satu jendela biasa dan satu jendela privat.

1. Pada fixture awal, masuk sebagai `penjual@tukarslot.test` memakai `DEMO_SELLER_PASSWORD`. Dari **Tiket Saya**, isi Rp150.000 dan klik **Tawarkan tiket** untuk A-07.
2. Buka **Acara → Pendar Malam**, klik **Ajukan pengalihan**, lalu masuk sebagai `pembeli@tukarslot.test` memakai `DEMO_BUYER_PASSWORD`. Setelah kembali ke halaman acara, klik **Ajukan pengalihan**. Status berubah menjadi **Menunggu persetujuan**.
3. Pada akun penjual, buka **Permintaan**, segarkan lalu pilih **Setujui**. A-07 muncul di **Tiket Saya** pembeli setelah muat ulang. Riwayat kedua akun mencatat pengalihan.
4. Untuk mengulang dari keadaan awal, jalankan tes Chromium terisolasi dengan konfigurasi database tes. Seed mempertahankan pemegang dan riwayat yang sudah tercatat.

### 4. Skenario penyelenggara R2

Pada demo Kali R2, buka [Dashboard Penyelenggara](http://127.0.0.1:5174/penyelenggara). R2 memakai PostgreSQL `tukarslot_r2_dev`, API `127.0.0.1:3004`, dan Vite `127.0.0.1:5174`. Sandi fixture disetel di `backend/.env.r2.local` secara lokal.

1. Masuk sebagai `panitia@tukarslot.test` dengan `DEMO_ORGANIZER_PASSWORD`. Buka **Penyelenggara → Buat acara**. Isi judul, lokasi, jadwal WIB, dan deskripsi. Simpan draf lalu pastikan acara belum terlihat di katalog.
2. Buka kembali draf, simpan perubahan jika ada, lalu klik **Terbitkan acara**. Acara kini dapat dibuka dari katalog.
3. Di halaman kelola acara, terbitkan `B-03` kepada `pembeli@tukarslot.test`. Akun ini sudah terverifikasi oleh seed demo.
4. Masuk sebagai pembeli dengan `DEMO_BUYER_PASSWORD`. B-03 tersedia di **Tiket Saya** setelah muat ulang. Isi harga penawaran lalu klik **Tawarkan tiket**. Periksa listing pada halaman detail acara.

Untuk menjalankan pasangan ini dari root di dua terminal, gunakan:

```bash
(cd backend && node --env-file=.env.r2.local dist/local.js)
API_PORT=3004 npm --prefix frontend run dev -- --host 127.0.0.1 --port 5174
```

## 🌐 Menyiapkan Neon dan Vercel

**Neon.** Siapkan branch pengembangan, preview, dan produksi sesuai lingkungan yang dipakai. Gunakan branch tes khusus dengan database berakhiran `_test` dan fixture sintetis. Simpan rahasia hanya di lingkungan backend. Atur `DATABASE_URL` dari endpoint pooled Neon (`-pooler`) dengan role runtime terbatas. Atur `DATABASE_URL_UNPOOLED` dari endpoint direct pada branch dan database yang sama dengan role migrasi. Backend mewajibkan jenis endpoint yang sesuai dan memakai verifikasi sertifikat TLS `verify-full`. Pool awal per instance maksimum 3 koneksi, dapat disetel melalui `DATABASE_POOL_MAX`.

Untuk tes Neon, set `TEST_DATABASE_URL` dan `TEST_DATABASE_URL_UNPOOLED` pada branch tes yang diotorisasi. Suite membuat dan menghapus database berakhiran `_test` dengan nama acak. Gunakan role pengujian dengan hak membuat database pada branch tes itu. Role runtime produksi cukup memiliki `CONNECT`, `USAGE` schema dan sequence, `SELECT` pada tabel aplikasi, `INSERT`/`UPDATE` pada tabel yang ditulis aksi pengguna, dan `DELETE` pada sesi, token akun, serta rate limit. Hak DDL berada pada role migrasi. Daftar grant untuk schema `public` yang dikhususkan untuk TukarSlot ada di [Panduan deployment](docs/DEPLOYMENT.md).

Jalankan build dan `npm run db:migrate` dari `backend/` dengan konfigurasi direct yang sudah diperiksa sebelum preview atau aplikasi memakai skema baru. Migrasi `003_organizer_dashboard.sql` berlaku maju, mempertahankan acara terbit dan histori tiket R1. Urutan migrasi Preview dan grant penerbitan tiket ada di [panduan R2](docs/DEPLOYMENT.md#migrasi-r2-pada-neon-dan-vercel-preview). Seed dijalankan eksplisit pada database pengembangan, tes, atau database Neon preview khusus yang sudah diperiksa. Data Anvil dan PostgreSQL R1 berasal dari checkpoint lokal.

**Vercel.** Buat dua proyek dari repo yang sama. Root **`backend`** menggunakan preset Express dan Node 24. Atur `APP_ORIGIN` ke origin HTTPS frontend yang dipasangkan dan `APP_STAGE` ke `preview` atau `production`. Root **`frontend`** menggunakan preset Vite. Atur `TUKARSLOT_API_ORIGIN` ke origin HTTPS backend pasangan pada environment yang sesuai. Browser memanggil `/api/…` di origin frontend. Rewrite API dijalankan sebelum fallback SPA, dan aset statis mempunyai path sendiri. Pastikan aturan akses preview mengizinkan request dari rewrite dan aplikasi mengembalikan cookie ke origin frontend.

**Email.** Preview memakai `MAIL_TRANSPORT=disabled`. Akun demo yang sudah terverifikasi dapat masuk dan memakai fitur tiket. Halaman daftar, permintaan tautan verifikasi, dan pemulihan menjelaskan status layanan email. Untuk pengiriman email pada backend Vercel, atur `MAIL_TRANSPORT=resend`, `MAIL_FROM` dari domain pengirim yang terverifikasi, dan `RESEND_API_KEY` di environment server. Nonaktifkan click tracking pada domain pengirim untuk tautan akun. Pengiriman dilacak oleh runtime Vercel hingga selesai. Status pemulihan tetap generik untuk alamat yang terdaftar dan alamat yang belum terdaftar. Kegagalan tercatat di log server dengan informasi yang disamarkan.

[Integrasi Neon di Vercel](https://neon.com/docs/guides/vercel-managed-integration) · [Pooling Neon](https://neon.com/docs/connect/connection-pooling) · [Express di Vercel](https://vercel.com/docs/frameworks/backend/express) · [Konfigurasi Vercel](https://vercel.com/docs/project-configuration/vercel-ts) · [Resend untuk Node.js](https://resend.com/docs/send-with-nodejs)

## 🧪 Pengujian

Dijalankan dari root repo di perangkat Kali.

```bash
npm --prefix backend run build
npm --prefix backend run db:migrate
npm --prefix backend run db:seed
npm --prefix backend run db:migrate -- --test
npm --prefix backend run db:seed -- --test
npm --prefix backend test
npm --prefix frontend run build
npm --prefix frontend run test:browser
npm --prefix frontend run test:browser -- --without-email
npm --prefix frontend run test:browser -- --live-demo
npm --prefix backend audit
npm --prefix frontend audit
```

- **Build** TypeScript backend dan Vite lulus. Bundle JavaScript awal 392,86 kB (129,51 kB gzip). Audit npm melaporkan 0 kerentanan pada frontend dan backend.
- **API** lulus 5 tes dan mencakup validasi target Neon preview, CSRF dan otorisasi objek, email yang belum terverifikasi, rotasi dan pencabutan sesi, pemulihan berumur 30 menit dengan token sekali pakai, rate limit di dua instance, serta aksi R1 yang bersaing dan berulang.
- **Chromium** mencakup URL langsung, refresh, Back/Forward, tujuan setelah masuk, fokus keyboard, registrasi dan reset lewat inbox tes, serta perpindahan A-07 dari UI hingga PostgreSQL. Suite terisolasi dan demo langsung lulus.
- **Tampilan** lulus 24 pemeriksaan axe WCAG A/AA pada 375, 768, dan 1440 px dengan kedua tema. Tombol utama mencapai rasio kontras 7,86:1 di tema terang dan 11,20:1 di tema gelap. Reduced motion dan navigasi keyboard juga diperiksa. Empat tangkapan layar tersedia di `cache/r1-routes-visual/`.
- **Mode preview tanpa email** juga diuji dengan fixture PostgreSQL lokal terisolasi. Chromium melewati masuk, pengajuan, persetujuan, muat ulang, dan keluar. Lihat [panduan deployment](docs/DEPLOYMENT.md) untuk menjalankan tes yang sama pada URL HTTPS Vercel dan database Neon.

### Hasil R2 di Kali

Dari root repo, R2 diverifikasi memakai PostgreSQL lokal dengan fixture terisolasi. Sesi demo R2 berjalan terpisah dari database R1.

```bash
npm --prefix backend run build
(cd backend && node --env-file=.env.r2.local dist/setup.js migrate)
(cd backend && node --env-file=.env.r2.local dist/setup.js seed)
(cd backend && node --env-file=.env.r2.local --test test/*.test.mjs)
npm --prefix frontend run build
(cd frontend && PROOF_DIR=../cache/r2-proof node --env-file=../backend/.env.r2.local test/browser.mjs)
```

- Migrasi dari database kosong dan dari skema R1 lulus. Upgrade skema R1 mempertahankan acara terbit, pemegang A-07, dan satu histori pengalihan.
- Ketujuh tes API lulus. Peserta dan penyelenggara lain ditolak saat mencoba menerbitkan tiket. Dua penerbitan bersamaan untuk kode yang sama menghasilkan satu tiket.
- Chromium membuktikan draf tersembunyi, acara terbit masuk katalog, dan B-03 muncul setelah muat ulang. PostgreSQL mencatat B-03 pada akun pembeli dengan penawaran Rp150.000. Alur pengalihan A-07 dan alur email lokal juga lulus.
- Pemeriksaan axe WCAG A/AA lulus pada 28 pemindaian. Suite memakai lebar 375, 768, dan 1440 px, tema terang dan gelap, serta reduced motion. Bukti layar tersimpan di `cache/r2-proof/`.

## 🎬 Demo Aplikasi

Demo Kali sudah menyimpan satu pengalihan A-07. Pembacaan PostgreSQL menunjukkan pemegang berubah dari `penjual@tukarslot.test` ke `pembeli@tukarslot.test`, harga penawaran Rp150.000, permintaan disetujui, listing tertutup, dan satu baris riwayat. Masuk sebagai pembeli untuk melihat kursi dan riwayatnya. [TukarSlot di Kali](http://127.0.0.1:5173/) · [Pendar Malam](http://127.0.0.1:5173/acara/pendar-malam)
