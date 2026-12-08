# Kopi Hari Ini - Sistem POS & HPP Otomatis

Sistem Point of Sales (POS) dan penghitungan Harga Pokok Penjualan (HPP / COGS) otomatis untuk UMKM kedai kopi **Kopi Hari Ini**.

## Fitur Utama

- **Otentikasi & RBAC Berlapis**: Login berbasis token Sanctum dengan pemisahan hak akses di server (`CheckRole` middleware + Laravel Policies) untuk 3 peran: **Admin**, **Kasir**, dan **Manajer Keuangan**.
- **Layar Kasir Cepat & Barcode Scanner**: Pencarian produk lokal (< 1 detik dengan debounce 150 ms) dari cache IndexedDB, deteksi input barcode scanner (< 30 ms antar karakter), dan tampilan terpisah antara kasir (tanpa info HPP/margin), pembayaran, dan struk thermal 58 mm (termasuk berbagi via WhatsApp).
- **Mode Offline & Sinkronisasi**: Cek kesehatan server (`/api/health` tiap 15 detik), penyimpanan transaksi offline di IndexedDB (Dexie.js) dengan `client_uuid` idempoten dan nomor sementara `OFF-XXXXX`, pengurangan stok optimis lokal, serta sinkronisasi batch berurutan saat online kembali.
- **HPP Dinamis (Rata-rata Tertimbang & FIFO)**: Pilihan metode runtime dari pengaturan toko, pratinjau HPP saat restock, perhitungan laba kotor otomatis per item & transaksi di server, serta valuasi aset persediaan.
- **Inventori & Buku Besar Append-Only**: Master produk, impor CSV, restock, sesi stock opname (`draft` -> `locked`), serta `stock_movements` permanen yang tidak dapat diubah atau dihapus.
- **Dashboard & Laporan Laba Rugi**: Omzet, laba kotor, margin, nilai aset persediaan, grafik 7 hari & tren margin 6 bulan, beban operasional bulanan, serta ekspor **PDF** dan **CSV**.

## Arsitektur Repositori

```
kopi-hari-ini-pos/
├── backend/              # Laravel API + Sanctum + Services (HppService, StockService, ReportService)
├── frontend/             # React + Vite + Tailwind CSS + TanStack Query + Zustand + Dexie.js
├── docker/               # Konfigurasi PHP & MySQL untuk development lokal
├── docker-compose.yml    # Layanan MySQL 8, PHP 8.2, Node 20
├── deploy.sh             # Script build & deploy otomatis
├── DEPLOYMENT.md         # Panduan deploy cPanel shared hosting & VPS Ubuntu + Nginx
└── .env.example          # Contoh konfigurasi environment backend
```

## Prasyarat

- PHP >= 8.2 (ekstensi `pdo_mysql`, `mbstring`, `openssl`, `curl`, `fileinfo`, `zip`, `bcmath`)
- Composer 2.x
- MySQL 8.0+ / MariaDB 10.4+ (engine InnoDB, `utf8mb4_unicode_ci`)
- Node.js >= 20 & npm

## Instalasi Lokal

### 1. Backend (Laravel)

```bash
cd backend
cp .env.example .env
# Pastikan DB_HOST, DB_DATABASE, DB_USERNAME, dan DB_PASSWORD sesuai dengan MySQL lokal
composer install
php artisan key:generate
php artisan migrate:fresh --seed
php artisan serve --port=8000
```

### 2. Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
# Buka http://localhost:5173
```

### 3. Docker Compose (Opsional)

```bash
docker compose up -d
```

Backend di Docker Compose terhubung ke layanan MySQL `mysql` dan menggunakan kredensial development yang didefinisikan di `docker-compose.yml`.

## Akun Demo Ter-seed

Semua akun demo memakai password: `password123`

| Nama | Username | Peran | Status | Beranda |
| --- | --- | --- | --- | --- |
| Achmad Fandanish | `achmad.f` | `admin` | Aktif | `/stok/produk` |
| Dewi Lestari | `kasir01` | `kasir` | Aktif | `/kasir` |
| Bagas Saputra | `kasir02` | `kasir` | Nonaktif | - |
| Sri Wulandari | `sri.manajer` | `manajer` | Aktif | `/dashboard` |

## Perintah Seeder & Reset Produksi

- Seed data demo lengkap (48 SKU, 6 bulan transaksi historis, beban operasional, riwayat restock):
  ```bash
  php artisan migrate:fresh --seed
  ```
- Kosongkan data demo sebelum serah terima ke klien:
  ```bash
  php artisan db:seed --class=DemoResetSeeder
  ```
- Isi data awal produksi (1 akun admin, 4 kategori dasar, pengaturan toko tanpa data demo):
  ```bash
  php artisan db:seed --class=ProductionSeeder
  ```
- Backup database MySQL (menyimpan 7 salinan terakhir di `storage/backups/`):
  ```bash
  php artisan backup:db
  ```

## Pengujian Otomatis & Build

```bash
# Backend PHPUnit (20 tests, 45 assertions)
cd backend
php artisan test

# Frontend Vitest (7 tests) & Production Build
cd frontend
npm test
npm run build
```

Lihat [DEPLOYMENT.md](DEPLOYMENT.md) untuk panduan lengkap deploy ke cPanel shared hosting maupun VPS Ubuntu + Nginx.
