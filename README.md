# 🎟️ TukarSlot

TukarSlot adalah pasar tiket ekstra konser yang memungkinkan pemegang mengalihkan kursi dengan pembayaran tUSD8 pada harga awal.

## 📖 Deskripsi Proyek

Saat penonton berhalangan hadir, kursinya dapat ditawarkan kepada penonton lain. Kontrak mencatat harga sejak penerbitan. Pembelian mengirim tUSD8 langsung ke penjual dan mengalihkan hak kursi dalam satu transaksi. Jika pembayaran gagal, penjual tetap menjadi pemegang kursi.

MVP mencakup konser fiktif Pendar Malam di Bandung, kursi demo A-07, kontrak TukarSlot, dan web app. Pengunjung dapat membuka katalog dan melihat harga serta status kursi tanpa wallet. Panitia memakai fixture untuk menerbitkan kursi. Web app menampilkan pemegang terkini dan mendukung aksi penjual serta pembeli. Verifikasi akses fisik berada di luar MVP.

## ✨ Fitur Utama

- Beranda responsif dengan katalog konser dan detail acara. Harga, pemegang, ID penawaran, dan tenggat A-07 dibaca dari kontrak.
- Penjual dapat membuka dan membatalkan penawaran. Pembukaan ulang menghasilkan ID baru.
- Dialog pembelian mengunci ID penawaran dan menampilkan penjual, harga, alamat kontrak, serta jaringan. Bila diperlukan, wallet diminta menyetujui allowance sebesar harga tiket.
- Pengalihan ditandai terkonfirmasi setelah receipt sukses memuat event yang cocok dengan aksi. Status kursi terkini dibaca terpisah dari bukti transaksi.
- Aktivitas menampilkan hash transaksi terkonfirmasi dari sesi halaman tersebut. Hash lokal hanya berlaku pada node Anvil yang menambangnya.

## 📁 Struktur Folder

```text
Tukar-Slot/
├── LICENSE / NOTICE.md
├── README.md
├── foundry.toml
├── .gitignore
├── docs/
│   ├── ASSETS.md                 # Sumber dan lisensi visual
│   └── MVP.md                    # Cakupan dan kriteria penerimaan
├── src/
│   ├── TukarSlot.sol             # Penerbitan dan pengalihan kursi
│   └── MockTUSD8.sol             # Token demo dengan 6 desimal
├── test/
│   └── TukarSlot.t.sol           # Tes Foundry
├── script/
│   ├── aevum-deploy.sh           # Simulasi dan deployment oleh organizer
│   ├── aevum-release.sh          # Receipt, Blockscout, dan build publik
│   ├── LocalFixture.s.sol        # Deployment dan data demo lokal
│   ├── run-local-fixture.sh      # Jalankan fixture di Anvil
│   └── fund-local-wallet.sh      # Dana lokal untuk alamat publik wallet uji
└── frontend/
    ├── .env.example              # Konfigurasi publik untuk Anvil dan Aevum
    ├── aevum-proof.mjs           # Receipt dan saldo tUSD8 di Aevum
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── tsconfig.json
    ├── sync-abi.mjs              # Salin ABI dari artefak build
    ├── src/
    │   ├── fonts/                # Font WOFF2
    │   ├── abi.ts
    │   ├── App.tsx
    │   ├── chain.ts
    │   ├── main.tsx
    │   ├── style.css
    │   ├── transactions.ts
    │   └── wallet.ts
    └── test/
        └── browser.mjs           # Chromium dan provider uji Anvil
```

`.tools/`, `lib/`, `out/`, `cache/`, `broadcast/`, `frontend/node_modules/`, `frontend/dist/`, dan `frontend/.env.local` dihasilkan atau diisi secara lokal.

Ilustrasi panggung menggunakan CSS. Sumber font dan lisensinya tercatat di [Aset visual](docs/ASSETS.md).

## 🛠️ Requirements

| Alat atau library | Versi yang digunakan | Kegunaan |
| --- | --- | --- |
| Node.js / npm | 24.22.3 / 11.19.1 | Dependensi dan build frontend |
| React / TypeScript / Vite | 19.3.1 / 5.9.3 / 7.3.8 | UI, pemeriksaan tipe, dan server lokal |
| viem / Lucide React | 2.58.10 / 1.87.0 | RPC, wallet, dan ikon |
| Foundry / Solidity | 1.10.1 / 0.8.30 | EVM Osaka, optimizer 200 runs, tes, dan Anvil |
| OpenZeppelin / forge-std | 5.7.0 / 1.9.7 | SafeERC20, mock token, dan tes |
| Python / Git | 3.14.10 / 2.53.0 | Baca akun RPC dan ambil dependensi |
| Chromium / Playwright Core | 156.0.8078.79 / 1.65.2 | Pengujian browser otomatis |
| MetaMask | Ekstensi browser | Tanda tangan manual dari akun uji |

## 🚀 Cara Menjalankan Secara Lokal

### 1. Siapkan Foundry dan dependensi kontrak bila belum ada

Untuk Kali Linux amd64, jalankan dari root proyek.

```bash
mkdir -p .tools/foundry-v1.10.1 lib
curl -fL -o .tools/foundry-v1.10.1.tar.gz https://github.com/foundry-rs/foundry/releases/download/v1.10.1/foundry_v1.10.1_linux_amd64.tar.gz
printf '577ba5548f74748c7e75bd324a98084b8812b1a34001b5c9527c832975ad06bc  .tools/foundry-v1.10.1.tar.gz\n' | sha256sum -c -
tar -xzf .tools/foundry-v1.10.1.tar.gz -C .tools/foundry-v1.10.1
git clone --depth 1 --branch v5.7.0 https://github.com/OpenZeppelin/openzeppelin-contracts.git lib/openzeppelin-contracts
git clone --depth 1 --branch v1.9.7 https://github.com/foundry-rs/forge-std.git lib/forge-std
.tools/foundry-v1.10.1/forge build
```

### 2. Jalankan Anvil dan fixture

Jalankan pada terminal pertama dari root proyek.

```bash
.tools/foundry-v1.10.1/anvil --host 127.0.0.1 --port 8545 --chain-id 31337 --silent
```

Pada terminal lain, dari root proyek.

```bash
bash script/run-local-fixture.sh
```

Skrip menerbitkan A-07 untuk penjual dan mengirim 10 tUSD8 mock kepada pembeli. Akun bawaan dipilih dari daftar akun Anvil dengan urutan panitia, penjual, pembeli. Harga A-07 adalah **2.000.000 unit** atau **2 tUSD8**. Simpan alamat **TukarSlot** dan **Mock tUSD8** yang dicetak oleh fixture terbaru.

### 3. Hubungkan frontend ke fixture terbaru

```bash
cd frontend
npm ci
cp .env.example .env.local
```

Isi `VITE_MARKET_ADDRESS` dan `VITE_TOKEN_ADDRESS` pada `.env.local` dengan alamat dari fixture terbaru. Pertahankan `VITE_NETWORK=local`, `VITE_CHAIN_ID=31337`, dan `VITE_RPC_URL=http://127.0.0.1:8545`. Berkas ini berisi konfigurasi publik saja.

```bash
npm run dev -- --port 5173 --strictPort
```

Buka `http://127.0.0.1:5173/` di browser pada komputer yang menjalankan Anvil. Setelah Anvil dimulai ulang, jalankan fixture lagi, perbarui kedua alamat dari output terbaru, dan jalankan ulang Vite. Perbarui juga alamat saat memasang fixture lain pada node yang sama.

ABI TukarSlot ada di `out/TukarSlot.sol/TukarSlot.json` dan ABI token ada di `out/MockTUSD8.sol/MockTUSD8.json`. Jalankan `npm run abi:sync` dari `frontend/` setelah membangun ulang kontrak jika ABI berubah.

### 4. Uji tanda tangan MetaMask dengan alamat publik akun uji

Pada pengujian manual, gunakan dua akun browser yang berbeda sebagai penjual dan pembeli. Tambahkan jaringan Anvil di MetaMask dengan RPC `http://127.0.0.1:8545`, chain ID `31337`, dan simbol gas `ETH`. Jalankan langkah berikut dari root proyek setelah mengisi alamat publik akun uji.

```bash
read -r -p 'Alamat publik penjual uji: ' WALLET_PENJUAL
read -r -p 'Alamat publik pembeli uji: ' WALLET_PEMBELI
TUKARSLOT_TEST_SELLER="$WALLET_PENJUAL" TUKARSLOT_TEST_BUYER="$WALLET_PEMBELI" bash script/run-local-fixture.sh
read -r -p 'Alamat TukarSlot dari fixture ini: ' TUKARSLOT_LOCAL
bash script/fund-local-wallet.sh "$TUKARSLOT_LOCAL" "$WALLET_PENJUAL"
bash script/fund-local-wallet.sh "$TUKARSLOT_LOCAL" "$WALLET_PEMBELI"
```

Skrip pendanaan beroperasi pada Anvil loopback chain 31337 serta menambah 10 tUSD8 mock dan 0,1 ETH uji ke alamat publik yang diberikan. ETH Anvil adalah gas lokal. tQDAY adalah gas untuk jaringan Aevum. Setelah memperbarui alamat pada `.env.local` dan memulai ulang Vite, hubungkan penjual dan buka penawaran. Ganti ke akun pembeli, tinjau dialog, lalu konfirmasi approval dan pembelian di ekstensi. Periksa receipt dan pemegang terbaru. Untuk satu pembelian A-07, saldo token penjual naik 2 tUSD8 dan saldo pembeli turun 2 tUSD8. Jika pembelian berhenti setelah approval, UI membaca ulang dan menampilkan allowance yang masih tersisa.

## 🔄 Alur Smart Contract

1. Panitia memanggil `issueSeat` untuk menetapkan pemegang dan harga.
2. Pemegang memakai `openOffer` atau `cancelOffer`. Setiap penawaran baru mendapat ID yang berbeda.
3. Web app membaca `getSeat`, `paymentToken`, dan `transferDeadline`. Status `Open` menjadi kedaluwarsa pada atau setelah tenggat. Pembatalan tetap diizinkan untuk penawaran yang masih terbuka.
4. Pembeli mengirim `buySeat(seatId, expectedOfferId)` setelah memeriksa saldo, allowance, dan penawaran terkini. Kontrak memakai harga dan penjual dari penyimpanan. SafeERC20 memindahkan token dalam transaksi yang sama dengan pengalihan kursi.

## 🧪 Pengujian

```bash
.tools/foundry-v1.10.1/forge fmt --check
.tools/foundry-v1.10.1/forge build
.tools/foundry-v1.10.1/forge test -vv
cd frontend
npm run build
npm audit
```

Format, kompilasi, dan **13 tes Foundry** lulus. Dua peringatan `block.timestamp` berkaitan dengan validasi tenggat pada deployment dan pada aksi transfer. Aturannya tetap berbasis waktu blok. Penawaran dapat dibuka atau dibeli sebelum tenggat dan pembatalan penawaran aktif tetap tersedia tepat pada tenggat maupun sesudahnya. UI memakai waktu blok yang sama. Pemeriksaan TypeScript dan build Vite lulus. `npm audit` melaporkan **0 temuan**. Vite masih memperingatkan ukuran chunk utama. Modul transaksi dimuat saat pertama dipakai, sehingga JavaScript awal turun dari 558,49 kB menjadi 533,82 kB (175,94 kB menjadi 168,80 kB dengan gzip).

### Pemeriksaan beranda

Di Chromium pada lebar 1440, 375, dan 320 px, CTA membuka katalog, tautan kartu membuka detail A-07, dan pengunjung dapat membaca status tanpa wallet. Pemeriksaan meliputi fokus keyboard, sentuhan, penyalinan alamat lengkap, kontras tombol dan panel, reduced motion, serta ketiadaan scroll horizontal.

### Tes Chromium pada Anvil terisolasi

Jalankan node uji di terminal tersendiri dari root proyek.

```bash
.tools/foundry-v1.10.1/anvil --host 127.0.0.1 --port 8546 --chain-id 31337 --silent
```

Di terminal lain jalankan fixture pada node uji. Salin alamat TukarSlot dan Mock tUSD8 dari hasilnya.

```bash
TUKARSLOT_TEST_PORT=8546 bash script/run-local-fixture.sh
```

Pada masing-masing terminal frontend dan tes, masuk ke `frontend/` dan set konfigurasi publik berikut. Vite pada terminal pertama memakai `npm run dev -- --port 5174 --strictPort`. Terminal kedua menjalankan `npm run test:browser`.

```bash
cd frontend
export VITE_NETWORK=local VITE_CHAIN_ID=31337 VITE_RPC_URL=http://127.0.0.1:8546
read -r -p 'TukarSlot uji: ' VITE_MARKET_ADDRESS
read -r -p 'Mock tUSD8 uji: ' VITE_TOKEN_ADDRESS
export VITE_MARKET_ADDRESS VITE_TOKEN_ADDRESS
```

Chromium lulus pada lebar **1440 px** dan **375 px**. Tes mencakup buka, batal, dan beli, receipt selain aksi yang diminta, transaksi pengganti yang membatalkan aksi, timeout dengan hash tetap terlihat, blok wallet yang berbeda, perubahan akun setelah approval, dan pembelian yang ditolak setelah approval dengan allowance tetap terbaca. Alur utama mengirim tepat 2 tUSD8 dan menolak pembeli kedua dengan ID lama tanpa perpindahan token.

Pada pengujian terakhir, hash pembelian `0x1f518a213ba8aba5aafde561206a97a88decac41305b542c0214eeb5df6fe9ef` memindahkan A-07 dari `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` ke `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC`. Saldo penjual **0 → 2 tUSD8**, pembeli **10 → 8 tUSD8**, dan pembeli kedua **10 → 10 tUSD8**. Script tes mengembalikan snapshot node uji, sehingga hash ini hanya tercatat sebagai bukti hasil pengujian.

Suite juga mengikuti CTA katalog sampai detail, menguji keyboard dan reduced motion, lalu mencocokkan event pengalihan dan transfer token dengan pemegang serta saldo terbaru. Hash dengan receipt yang belum dapat diperiksa tetap tersedia setelah halaman dimuat ulang di tab yang sama. Provider tes memakai akun Anvil. Uji beranda baru melalui ekstensi MetaMask masih perlu dilakukan seperti langkah 4.

## 🌐 Deployment Aevum

Aevum Testnet menggunakan chain ID **44005**, RPC `https://rpc-test.qday.info`, dan gas tQDAY. Pembayaran menggunakan tUSD8 resmi di `0x456569838f1d43009A91ebA4263147Afd7233483` dengan 6 desimal. Kontrak menerima alamat token tersebut dan `transferDeadline` saat deployment. Rencana tenggat perdagangan adalah **17 Desember 2026 pukul 00.00 WIB** (`1797440400`, **16 Desember pukul 17.00 UTC**).

### 1. Siapkan akun dan tinjau rencana

Gunakan wallet testnet yang khusus untuk demo. Siapkan tQDAY untuk organizer, penjual, dan pembeli, serta minimal 2 tUSD8 untuk pembeli dari faucet resmi. Organizer akan menjadi alamat pengirim transaksi deployment.

```bash
read -r -p 'Organizer: ' ORGANIZER
read -r -p 'Penjual: ' SELLER
read -r -p 'Pembeli: ' BUYER
bash script/aevum-deploy.sh plan "$ORGANIZER" "$SELLER" "$BUYER"
```

Setelah rencana disetujui dan alur MetaMask pada Anvil diverifikasi, jalankan mode deployment dari terminal Kali milik organizer. Pakai nonce yang ditampilkan oleh mode `plan`. Untuk Ledger:

```bash
read -r -p 'Nonce yang diperiksa: ' DEPLOY_NONCE
bash script/aevum-deploy.sh deploy "$ORGANIZER" "$SELLER" "$BUYER" "$DEPLOY_NONCE" --ledger
```

Untuk keystore terenkripsi lokal, ganti `--ledger` dengan `--keystore` dan path ke file keystore di luar proyek. Masukkan kata sandi hanya ketika diminta oleh terminal penandatanganan. Periksa receipt dan nonce bila konfirmasi terlambat sebelum mengulang tindakan.

### 2. Periksa dan verifikasi kontrak

```bash
read -r -p 'Alamat TukarSlot Aevum: ' MARKET
read -r -p 'Hash deployment: ' DEPLOY_HASH
bash script/aevum-release.sh inspect "$MARKET" "$DEPLOY_HASH" "$ORGANIZER"
bash script/aevum-release.sh verify "$MARKET" "$DEPLOY_HASH" "$ORGANIZER"
```

Selanjutnya organizer menandatangani `issueSeat(bytes32,address,uint256)`. Gunakan ID dari `.tools/foundry-v1.10.1/cast keccak A-07`, alamat penjual yang sudah diperiksa, dan harga `2000000`. Baca `getSeat(bytes32)` sesudah receipt sukses untuk mengonfirmasi pemegang dan harga.

### 3. Build situs dan verifikasi pembelian

Setelah source terverifikasi dan A-07 terbit:

```bash
npm --prefix frontend ci
bash script/aevum-release.sh build "$MARKET" "$DEPLOY_HASH" "$ORGANIZER"
```

Sajikan `frontend/dist/` sebagai situs statis HTTPS. Untuk host yang membangun dari repo, gunakan root `frontend`, perintah `npm ci && npm run build`, output `dist`, dan kelima variabel publik dari contoh konfigurasi Aevum. Gunakan alamat TukarSlot yang terverifikasi. Buka situs dari sesi browser yang bersih pada desktop dan mobile. Pastikan A-07 terbaca dan tautan explorer mengarah ke Aevum.

Buka penawaran sebagai penjual, lalu lakukan pembelian melalui situs sebagai pembeli. Setelah konfirmasi, masukkan hash pembelian ke pemeriksaan bukti.

```bash
read -r -p 'Hash pembelian: ' PURCHASE_HASH
node frontend/aevum-proof.mjs "$MARKET" "$PURCHASE_HASH" "$SELLER" "$BUYER"
```

Perintah memeriksa event pasar dan token serta mencocokkan pemegang dan saldo tepat sebelum dan sesudah blok pembelian. Untuk demo, hindari transaksi tambahan dari kedua wallet pada blok yang sama agar selisih saldo dapat dibandingkan langsung.

Sumber resmi: [parameter jaringan](https://wiki.qday.info/Knowledge/reference/chains), [token](https://wiki.qday.info/Knowledge/reference/tokens), [faucet](https://faucet.qday.info/), dan [verifikasi Blockscout](https://wiki.qday.info/Knowledge/technical/developer-guide/contract-verification/).

## 🎬 Demo Aplikasi

Demo lokal tersedia di `http://127.0.0.1:5173/` ketika Anvil dan Vite berjalan. RPC Aevum, bytecode token, simbol, dan desimal telah diperiksa. Simulasi constructor tanpa akun terpilih memperkirakan 663.763 unit gas. Deployment, verifikasi source, URL publik, dan bukti transaksi Aevum menunggu penandatanganan dan verifikasi. Tanda tangan MetaMask pada Anvil masih menunggu pengujian dengan dua akun uji.
