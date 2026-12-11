# Deployment TukarSlot

Gunakan branch Neon dan pasangan proyek Vercel sesuai environment yang disetujui. Terapkan migrasi sebelum aplikasi memakai branch baru. Simpan URL direct pada environment operator migrasi. Proses aplikasi hanya memerlukan URL pooled.

## Hak role runtime

Contoh berikut mengasumsikan database `tukarslot_app`, schema `public` khusus aplikasi, dan role login `tukarslot_runtime`. Gunakan role migrasi untuk menjalankan grant setelah kedua migrasi selesai. Role runtime perlu akses SQL biasa. Pastikan role runtime tidak mewarisi hak pemilik schema atau role administrasi.

```sql
GRANT CONNECT ON DATABASE tukarslot_app TO tukarslot_runtime;
GRANT USAGE ON SCHEMA public TO tukarslot_runtime;
GRANT SELECT ON schema_migrations, users, sessions, events, tickets, listings,
  transfer_requests, ticket_transfers, account_tokens, auth_rate_limits TO tukarslot_runtime;
GRANT INSERT, UPDATE ON users, listings, transfer_requests, account_tokens, auth_rate_limits TO tukarslot_runtime;
GRANT UPDATE ON tickets TO tukarslot_runtime;
GRANT INSERT ON sessions, ticket_transfers TO tukarslot_runtime;
GRANT DELETE ON sessions, account_tokens, auth_rate_limits TO tukarslot_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO tukarslot_runtime;
```

Gunakan URL pooled dengan role runtime di Vercel. Untuk migrasi, masukkan URL runtime dan URL direct ke environment operator pada pasangan database yang sudah ditinjau. Jalankan `npm ci`, `npm run build` dan `npm run db:migrate` dari `backend/`. Pemeriksaan kesiapan `GET /api/health` memerlukan akses baca `schema_migrations`. Uji akses data dan aksi dari role runtime sebelum mengaktifkan preview bagi penguji.

## Cek preview

1. Pasangkan origin HTTPS frontend dengan `APP_ORIGIN` backend. Gunakan origin backend yang sama di `TUKARSLOT_API_ORIGIN` frontend. Pilih pasangan environment sebelum build agar URL rewrite sesuai.
2. Buka `/acara/pendar-malam` dan `/masuk` secara langsung, muat ulang, dan periksa aset yang dirujuk oleh halaman. `/api/health` dan `/api/events` harus memberikan JSON. Endpoint API yang tidak dikenal mengembalikan JSON 404, sedangkan rute UI yang tidak dikenal menampilkan halaman 404.
3. Gunakan akun sintetis yang diotorisasi untuk login melalui hostname frontend. Periksa cookie `__Host-tukarslot_session` di browser, `Cache-Control: private, no-store`, dan penolakan origin lain pada aksi tulis. Gunakan satu origin frontend konsisten untuk flow login dan tautan email.
4. Jalankan registrasi dan pemulihan dengan alamat tes yang disetujui. Periksa pengirim Resend, masa berlaku, dan bahwa URL fragmen tidak tercatat pada request. Gunakan data yang disiapkan di branch pengujian saat mengulang pengalihan.

Pengelolaan koneksi dapat memakai [Neon MCP](https://neon.com/docs/ai/neon-mcp-server) dan [Vercel MCP](https://vercel.com/docs/agent-resources/vercel-mcp) setelah akses pada proyek diberikan.
