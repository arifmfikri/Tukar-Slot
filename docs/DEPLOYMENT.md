# Deployment TukarSlot

Gunakan branch Neon dan pasangan proyek Vercel sesuai environment yang disetujui. Terapkan migrasi sebelum aplikasi memakai branch baru. Simpan URL direct pada environment operator migrasi. Proses aplikasi hanya memerlukan URL pooled.

## Hak role runtime

Contoh berikut mengasumsikan database `tukarslot_app`, schema `public` khusus aplikasi, dan role login `tukarslot_runtime`. Gunakan role migrasi untuk menjalankan grant setelah migrasi selesai. Role runtime perlu akses SQL biasa. Pastikan role runtime tidak mewarisi hak pemilik schema atau role administrasi.

```sql
GRANT CONNECT ON DATABASE tukarslot_app TO tukarslot_runtime;
GRANT USAGE ON SCHEMA public TO tukarslot_runtime;
GRANT SELECT ON schema_migrations, users, sessions, events, tickets, listings,
  transfer_requests, ticket_transfers, account_tokens, auth_rate_limits TO tukarslot_runtime;
GRANT INSERT, UPDATE ON events, listings, transfer_requests, account_tokens, auth_rate_limits TO tukarslot_runtime;
GRANT INSERT, UPDATE ON tickets TO tukarslot_runtime;
REVOKE INSERT, UPDATE ON users FROM tukarslot_runtime;
GRANT INSERT (email, display_name, password_hash) ON users TO tukarslot_runtime;
GRANT UPDATE (password_hash, email_verified_at) ON users TO tukarslot_runtime;
GRANT INSERT ON sessions, ticket_transfers TO tukarslot_runtime;
GRANT DELETE ON sessions, account_tokens, auth_rate_limits TO tukarslot_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO tukarslot_runtime;
```

Gunakan URL pooled dengan role runtime di Vercel. Untuk migrasi, masukkan URL runtime dan URL direct ke environment operator pada pasangan database yang sudah ditinjau. Jalankan `npm ci`, `npm run build` dan `npm run db:migrate` dari `backend/`. Pemeriksaan kesiapan `GET /api/health` memerlukan akses baca `schema_migrations`. Uji akses data dan aksi dari role runtime sebelum mengaktifkan preview bagi penguji.

## Migrasi R2 pada Neon dan Vercel Preview

1. Cocokkan proyek, branch Neon, dan nama database Preview dengan environment operator. Dari branch R2 jalankan `npm --prefix backend run build` dan `npm --prefix backend run db:migrate:preview` memakai endpoint direct dan role migrasi. Migrasi `003_organizer_dashboard.sql` menandai acara R1 sebagai terbit, memberi peran penyelenggara kepada pemilik acara lama, dan menambahkan format kode tiket yang kanonis. Periksa terlebih dahulu kode lama bila fixture pernah diubah secara manual. Kode harus terdiri dari 1–32 huruf kapital ASCII, angka, atau tanda hubung di antara bagian kode. Migrasi membatalkan seluruh perubahan jika ada kode lama yang tidak memenuhi constraint.
2. Terapkan grant di atas untuk role runtime yang sebenarnya. R2 membutuhkan `INSERT` dan `UPDATE` atas `events`, `INSERT` atas `tickets`, serta akses sequence. Batasi perubahan `users.role` ke role migrasi atau administrator. Periksa `schema_migrations` untuk `003_organizer_dashboard.sql` dan cek Pendar Malam masih terbit beserta pemegang dan histori A-07. Seed hanya untuk fixture sintetis yang memang memerlukan akun demo.
3. Siapkan backend R2, pastikan `/api/health` merespons `{"status":"ok"}`, lalu pasangkan frontend Preview R2 dengan backend tersebut. Arahkan pengujian ke pasangan R2 sebelum penyelenggara mulai membuat draf. Gunakan database atau branch uji terpisah bila ingin mengulang alur A-07 dari awal.
4. Uji katalog sebagai pengunjung, lalu masuk sebagai penyelenggara untuk membuat draf, menerbitkan acara dan menerbitkan tiket. Masuk sebagai penerima untuk memeriksa tiket setelah muat ulang. Verifikasi kepemilikan dan satu baris tiket untuk kode tersebut di Neon.

## Seed Neon khusus preview

Pada proyek Neon yang diotorisasi, gunakan branch preview dan database khusus seperti `tukarslot_preview`. Tambahkan konfigurasi lokal backend melalui `backend/.env.preview.local`. Set `APP_STAGE=preview`, `PREVIEW_DATABASE_NAME`, dan `PREVIEW_DATABASE_HOST` dari detail endpoint direct branch tersebut. Isi `DATABASE_URL` dengan endpoint pooled role runtime dan `DATABASE_URL_UNPOOLED` dengan endpoint direct role pemilik. Isi tiga variabel `DEMO_*_PASSWORD` dengan sandi unik untuk fixture ini.

Dari root repo, jalankan perintah berikut. Perintah preview memeriksa pasangan endpoint, nama database, dan database aktif sebelum melakukan perubahan. Seed mempertahankan riwayat apabila fixture telah dipakai.

```bash
npm --prefix backend run build
npm --prefix backend run db:migrate:preview
npm --prefix backend run db:seed:preview
```

Pada environment **Preview** proyek backend Vercel, set `APP_STAGE=preview`, `APP_ORIGIN` ke origin frontend HTTPS yang dipasangkan, dan `MAIL_TRANSPORT=disabled`. Isi nama dan host database yang sama dengan konfigurasi operator. Simpan hanya URL pooled sebagai `DATABASE_URL` sensitif di Vercel backend. URL direct dan sandi demo cukup berada di environment operator. Registrasi, pengiriman ulang tautan verifikasi, dan permintaan reset menunjukkan status email nonaktif. Login dan pengalihan tiket dapat dipakai oleh akun demo terverifikasi. Pengujian email tetap memakai inbox lokal.

## Upload source lokal ke Vercel

Tetapkan root proyek Vite ke `frontend` dan root proyek Express ke `backend`. Periksa scope tim, nama proyek, dan environment Preview sebelum upload. Untuk memakai CLI dari Kali, jalankan `npx --yes vercel@69.0.0 login` jika sesi lokal belum aktif. Pakai ekspor Git yang hanya berisi berkas tracked untuk root aplikasi. Pada ekspor di bawah direktori cache repo, batasi pencarian metadata Git ke direktori ekspor. Pilihan `--project` menentukan proyek tanpa menautkan direktori.

```bash
EXPORT_PARENT="$(mktemp -d "$PWD/cache/vercel-preview.XXXXXX")"
BACKEND_EXPORT="$EXPORT_PARENT/backend-source"
FRONTEND_EXPORT="$EXPORT_PARENT/frontend-source"
mkdir -p "$BACKEND_EXPORT" "$FRONTEND_EXPORT"
git archive HEAD backend | tar -x -C "$BACKEND_EXPORT"
git archive HEAD frontend | tar -x -C "$FRONTEND_EXPORT"

GIT_CEILING_DIRECTORIES="$EXPORT_PARENT" npx --yes vercel@69.0.0 deploy "$BACKEND_EXPORT" \
  --project "$BACKEND_PROJECT" --scope "$VERCEL_TEAM" --environment preview --yes
GIT_CEILING_DIRECTORIES="$EXPORT_PARENT" TUKARSLOT_API_ORIGIN="$BACKEND_PREVIEW_ORIGIN" \
  npx --yes vercel@69.0.0 deploy "$FRONTEND_EXPORT" \
  --project "$FRONTEND_PROJECT" --scope "$VERCEL_TEAM" --environment preview \
  --build-env "TUKARSLOT_API_ORIGIN=$BACKEND_PREVIEW_ORIGIN" --yes
```

Pasangkan satu origin frontend preview yang stabil untuk `APP_ORIGIN` backend. Jika backend preview memakai proteksi, set flag build `TUKARSLOT_PROTECTED_BACKEND=1` pada frontend. Isi `TUKARSLOT_BACKEND_PROTECTION_BYPASS` sebagai environment sensitif Preview frontend memakai token automation dari proyek backend pasangan. Routing Vercel menambahkan header hanya ke rewrite `/api/`. Untuk Chromium, utamakan token OIDC pengembangan dari proyek frontend. Jika pengujian browser memakai token automation preview, masukkan `TUKARSLOT_PREVIEW_BYPASS_SECRET` hanya ke file environment operator. Gunakan nilai untuk proyek frontend yang sudah diperiksa.

## Cek preview

1. Pasangkan origin HTTPS frontend dengan `APP_ORIGIN` backend. Gunakan origin backend yang sama di `TUKARSLOT_API_ORIGIN` frontend. Pilih pasangan environment sebelum build agar URL rewrite sesuai.
2. Buka `/acara/pendar-malam` dan `/masuk` secara langsung, muat ulang, dan periksa aset yang dirujuk oleh halaman. `/api/health` dan `/api/events` harus memberikan JSON. Endpoint API yang tidak dikenal mengembalikan JSON 404, sedangkan rute UI yang tidak dikenal menampilkan halaman 404.
3. Gunakan akun sintetis yang diotorisasi untuk login melalui hostname frontend. Periksa cookie `__Host-tukarslot_session` di browser, `Cache-Control: private, no-store`, dan penolakan origin lain pada aksi tulis. Gunakan satu origin frontend konsisten untuk flow login dan tautan email.
4. Pada preview tanpa Resend, buka halaman daftar dan pemulihan untuk memastikan pesan email nonaktif. Jalankan registrasi dan pemulihan yang mengirim tautan lewat inbox lokal.
5. Isi `APP_ORIGIN` pada `backend/.env.preview.local` dengan origin HTTPS frontend yang dipasangkan. Jalankan `npm --prefix frontend run test:browser:preview` dari root. Runner memerlukan A-07 di penjual pada fixture baru dan membaca PostgreSQL untuk membuktikan pemegang berubah sekali. Hasil pengalihan disimpan di Neon.

Pengelolaan koneksi dapat memakai [Neon MCP](https://neon.com/docs/ai/neon-mcp-server) dan [Vercel MCP](https://vercel.com/docs/agent-resources/vercel-mcp) setelah akses pada proyek diberikan.
