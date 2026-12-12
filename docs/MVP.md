# Spesifikasi MVP TukarSlot

TukarSlot mengalihkan hak atas tiket ekstra untuk acara. MVP berisi konser fiktif Pendar Malam di Bandung dan kursi A-07 dengan penjualan awal habis. Katalog dan penawaran dapat dibaca oleh pengunjung.

| Peran | Hak |
| --- | --- |
| Pengunjung | Melihat acara dan status tiket ekstra. |
| Penyelenggara | Membuat draf acara miliknya, menerbitkannya ke katalog, dan menerbitkan tiket kepada akun beremail terverifikasi. |
| Pemegang tiket | Membuka satu penawaran atas tiketnya dan menyetujui atau menolak permintaan yang diterima. |
| Calon pemegang | Mengajukan pengalihan pada penawaran yang tersedia dan menarik permintaan sebelum diputuskan. |

## Aturan penerbitan

- Draf hanya terlihat di dashboard penyelenggara pemilik. Publikasi membuka halaman acara di katalog dan mengaktifkan penerbitan tiket.
- Registrasi publik membuat akun peserta. Peran penyelenggara berasal dari fixture atau administrasi.
- Kode tiket dinormalisasi menjadi huruf kapital dan unik per acara. Penerbitan bersamaan untuk kode yang sama hanya menghasilkan satu tiket.
- Pemegang baru bisa melihat tiket melalui Tiket Saya dan memasangnya sebagai penawaran.

## Aturan pengalihan

- Satu tiket memiliki satu pemegang aktif. Harga rupiah yang dipasang pemegang adalah harga penawaran.
- Penawaran baru berstatus **Tersedia**, termasuk ketika penjualan awal telah habis. Permintaan aktif membuat penawaran **Menunggu persetujuan**.
- Penolakan dan penarikan mengembalikan penawaran ke **Tersedia**. Persetujuan menutup penawaran dan menampilkan **Tiket dialihkan**.
- PostgreSQL mengunci baris yang relevan untuk memproses keputusan. Pemegang, penawaran, permintaan, dan riwayat berubah dalam satu transaksi. Indeks unik mencegah listing ganda serta lebih dari satu reservasi aktif.
- API menentukan identitas dari sesi server dan memeriksa hak atas tiket serta permintaan. Pengajuan pada tiket sendiri, keputusan dari pihak lain, dan keputusan baru pada permintaan terminal ditolak. Pengulangan keputusan identik mengembalikan status sebelumnya. Kedua akun dapat membaca riwayatnya sendiri.
- Pembayaran, validasi akses di lokasi, pertukaran jadwal, tiket siaga, slot pembatalan, waitlist, dan API publik untuk integrasi berada di luar MVP.

## Akun dan rute

Rute katalog dan detail bersifat publik. Tiket Saya, Permintaan, Riwayat, serta Akun membutuhkan sesi server. Pengguna baru memverifikasi email sebelum aksi pengalihan. Login hanya mengembalikan pengguna ke tujuan internal yang valid. Reset kata sandi memakai tautan sekali pakai dengan masa berlaku 30 menit dan mencabut sesi akun ketika berhasil.

## Kriteria penerimaan

- Penyelenggara membuat, menyunting, dan menerbitkan acara dari dashboard. B-03 diterbitkan kepada peserta terverifikasi, tampil setelah muat ulang, dan dapat ditawarkan. Peserta serta penyelenggara lain tidak dapat menerbitkan tiket pada acara itu.

- A-07 bisa ditawarkan, diajukan, lalu dialihkan dengan dua akun melalui Chromium. Setelah refresh, UI dan PostgreSQL menunjukkan akun pembeli sebagai pemegang dan satu riwayat pengalihan.
- Permintaan paralel menghasilkan satu reservasi. Percobaan ulang persetujuan tidak menghasilkan perpindahan atau riwayat baru.
- Katalog, detail acara, dan Tiket Saya dapat digunakan pada lebar 375, 768, dan 1440 px pada kedua tema dengan fokus yang terlihat dan tanpa scroll horizontal.
