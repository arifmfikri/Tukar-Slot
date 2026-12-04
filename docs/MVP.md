# Spesifikasi MVP TukarSlot

## Peran

| Peran | Hak dan batas |
| --- | --- |
| Panitia | Menerbitkan tiket awal dengan pemegang dan harga tetap; membaca pemegang terkini. Setelah terbit, tidak dapat mengubah harga atau memindahkan kursi peserta. |
| Penjual | Pemegang kursi dapat membuka penawaran sebelum tenggat dan dapat membatalkan penawaran yang masih aktif, termasuk pada atau setelah tenggat. |
| Pembeli | Melihat kursi, harga, penjual, dan ID penawaran; menyetujui allowance tepat sejumlah harga; membeli ID penawaran yang masih sah. |

## Status

| Objek | Status | Makna |
| --- | --- | --- |
| Tiket | Diterbitkan | Kursi mempunyai pemegang dan harga awal yang tidak berubah. |
| Tiket | Sudah Dialihkan | Hak kursi berpindah setelah pembelian terkonfirmasi; riwayat transaksi dapat dibuka di explorer. |
| Penawaran | Tersedia | Pemegang terkini membuka penawaran dan batas waktu belum terlewati. |
| Penawaran | Dibatalkan | Pemegang membatalkan; ID penawaran tidak lagi dapat dibeli. |
| Penawaran | Kedaluwarsa | Waktu pengalihan terlewati; pembelian ditolak di kontrak. |
| Penawaran | Terjual | Pembelian terkonfirmasi; pembeli lain dengan ID yang sama ditolak. |
| UI transaksi | Menunggu Konfirmasi | Pengguna sudah mengirim transaksi; hasil belum boleh ditampilkan sebagai berhasil. |

Setiap penawaran baru mendapat ID baru, termasuk setelah pembatalan. Penawaran lama tidak aktif kembali. Label UI mengikuti status kontrak dan tidak menjanjikan keberhasilan sebelum konfirmasi.

## Aturan pembayaran

- Harga tiket dicatat sekali saat panitia menerbitkan tiket dan tidak dapat diubah. Kontrak mengambil nominal serta penerima dari penawaran sah, bukan dari input pembeli.
- Penawaran hanya sah jika dibuat oleh pemegang kursi saat ini dan masih aktif. Tenggat tunggal ditetapkan saat deployment. Pembukaan dan pembelian hanya boleh saat `block.timestamp < transferDeadline`; tepat pada tenggat dan setelahnya ditolak. Pembatalan penawaran aktif tetap boleh dilakukan. Pembelian menyebut ID penawaran yang dilihat pembeli.
- Kontrak menggunakan tUSD8 (6 desimal di testnet; mock 6 desimal di Anvil) dan SafeERC20 untuk memindahkan harga ke penjual. Perpindahan token dan hak kursi berada dalam satu transaksi sehingga keduanya berhasil atau keduanya batal.
- UI meminta allowance sesuai nominal pembelian. Jika allowance sudah cukup, UI harus menampilkan kondisinya dengan jelas. Tanda tangan dan transaksi tetap berada di bawah kendali pengguna.
- Pembelian kedua, ID lama, penawaran batal, penawaran kedaluwarsa, pembayaran gagal, atau jaringan salah tidak boleh menghasilkan status sukses palsu.

## Matriks pengujian

| Skenario | Hasil yang diharapkan | Tempat cek |
| --- | --- | --- |
| Pembelian berhasil | Saldo penjual bertambah sebesar harga, saldo pembeli berkurang, pemegang kursi menjadi pembeli, penawaran terjual, event dan hash tersedia. | Foundry + Anvil/UI |
| Saldo atau allowance tidak cukup / transfer token gagal | Transaksi pembelian gagal; pemegang, status penawaran, dan saldo tidak berubah. | Foundry + Anvil |
| Bukan pemegang membuka penawaran | Ditolak; tidak ada penawaran baru. | Foundry |
| Bukan pemegang membatalkan penawaran | Ditolak; penawaran tetap aktif. | Foundry |
| Pemegang membatalkan penawaran | ID itu tidak dapat dibeli; pembukaan ulang memakai ID baru. | Foundry + UI |
| Batas waktu pengalihan terlewati | Penawaran tidak dapat dibuka atau dibeli sesuai aturan waktu kontrak. | Foundry |
| Dua pembeli memakai ID sama | Tepat satu pembelian berhasil; pembelian berikutnya ditolak tanpa memindahkan token. | Foundry + Anvil/UI |
| Akun wallet berganti | Pemegang, aksi yang tersedia, allowance, dan status transaksi diperbarui. | UI |
| Jaringan salah | Aksi transaksi diblokir atau diarahkan untuk mengganti jaringan; tidak ada status sukses. | UI |
| Pengguna membatalkan tanda tangan | UI kembali ke kondisi aman dengan pesan jelas; tidak ada perubahan kursi atau pembayaran. | UI |

## Kriteria penerimaan UI

- Desktop: kartu detail kursi di kiri, ringkasan pembelian di kanan, aktivitas di bawah.
- Mobile: urutan kartu kursi, tombol beli, lalu aktivitas; tanpa scroll horizontal dan dengan target sentuh yang mudah digunakan.
- Glassmorphism ringan memakai lavender, mint, dan pink. Panel transaksi dan dialog konfirmasi cukup solid agar harga, wallet tujuan, status, dan tombol dapat dibaca.
- Istilah status, warna, dan tipografi konsisten antar ukuran layar. Ikon dari sumber resmi Lucide jika diperlukan dan selalu disertai teks.
- UI memperlihatkan harga tetap, penjual, ID penawaran, status konfirmasi, pemegang terkini, dan tautan transaksi pembelian di Aevum Explorer setelah transaksi dikonfirmasi.
- Panel panitia, bila ada, hanya membaca pemegang kursi terkini. Verifikasi akses masuk fisik tidak termasuk MVP.
