# Lokasi — Inventory & Penjualan Multi-Lokasi

Fondasi aplikasi inventory dan penjualan multi-lokasi (1 gudang utama + banyak counter) menggunakan Nuxt 3, Vue 3, TypeScript, Nitro/H3, PostgreSQL (`pg`), dan Tailwind CSS.

**Status saat ini: Tahap 4 — POS.** Fondasi sistem (autentikasi sesi server-side, RBAC berbasis database, pengguna, lokasi, katalog produk), dashboard dengan ringkasan persediaan, modul persediaan (stok per lokasi, penerimaan barang & batch dengan HPP FIFO, nomor seri/IMEI, QR code, transfer stok dengan approval penuh), serta modul POS (shift kasir satu aktif per lokasi, penjualan tanpa diskon, reservasi 24 jam dengan harga terkunci, void sebelum tutup shift dengan approval atasan) sudah berjalan. Stock opname, retur, dan laporan belum dibuat (lihat [Rencana tahap berikutnya](#rencana-tahap-berikutnya)).

## Prasyarat

- Node.js 20 atau lebih baru
- PostgreSQL 14 atau lebih baru (proyek ini diuji dengan PostgreSQL 16)

## 1. Konfigurasi lingkungan

Salin `.env.example` menjadi `.env`, lalu sesuaikan nilainya:

```env
DATABASE_URL=postgres://postgres:postgres@localhost:5432/inventory
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/inventory_test
AUTH_SECRET=replace-with-a-random-secret-at-least-32-characters
SESSION_TTL_HOURS=8
```

| Variabel | Keterangan |
| --- | --- |
| `DATABASE_URL` | Koneksi database utama. |
| `TEST_DATABASE_URL` | Koneksi database uji (dipakai `db:migrate:test` dan `db:seed:test`). |
| `AUTH_SECRET` | Rahasia aplikasi (minimal 32 karakter acak). |
| `SESSION_TTL_HOURS` | Umur sesi login dalam jam (default `8`). |

## 2. Menyiapkan PostgreSQL

Gunakan instance PostgreSQL Anda sendiri, atau di Windows dengan PostgreSQL portabel yang sudah disiapkan di proyek ini:

```powershell
# Start / stop / cek status PostgreSQL lokal (default: %USERPROFILE%\pgsql dan %USERPROFILE%\pgsql-data)
npm run db:start
npm run db:status
npm run db:stop
```

Buat database bila belum ada (contoh dengan `createdb`/`psql`):

```powershell
createdb -U postgres -h localhost inventory
createdb -U postgres -h localhost inventory_test
```

## 3. Instalasi, migration, dan seed

```bash
npm install
npm run db:migrate        # menerapkan database/migrations/*.sql secara berurutan
npm run db:seed           # data awal: lokasi, role, akun demo, kategori, satuan, produk, pemasok, stok & transfer demo
npm run dev               # buka http://localhost:3000
```

Untuk database uji gunakan `npm run db:migrate:test` lalu `npm run db:seed:test`.

Migration yang tersedia:

| File | Isi |
| --- | --- |
| `001_initial_schema.sql` | Skema awal `users` dan `locations`. |
| `002_rbac_schema.sql` | Role, permission, `role_permissions`, `user_roles`, `user_sessions`, `audit_logs`, perluasan `users` (lockout, login terakhir) dan `locations` (tipe, alamat, telepon), seed role & permission, migrasi role lama. |
| `003_product_catalog.sql` | `product_categories`, `units`, `products`, `product_variants`. |
| `004_inventory_schema.sql` | `suppliers`, `stock_receipts` + `stock_receipt_items`, `stock_transfers` + `stock_transfer_items`, `stock_transfer_item_serials`, `stock_transfer_item_layers`, `inventory_batches`, `inventory_stocks`, `inventory_serials`, `inventory_movements`. |
| `005_pos_schema.sql` | `cash_register_shifts` (satu shift aktif per lokasi), `sales` + `sale_items`, `reservations` + `reservation_items`, sequence dokumen POS. |
| `006_pos_reservation_serials.sql` | Nomor seri berstatus `reserved` untuk reservasi POS (tanpa `reserved_transfer_id`) + indeks `reservation_items.serial_id`. |

Runner migration (`scripts/migrate.ts`) bersifat transaksional per file, mencatat migration di tabel `schema_migrations`, dan memakai advisory lock agar dua proses tidak berjalan bersamaan.

### Akun demo hasil seed

> Ganti seluruh kata sandi akun demo sebelum dipakai di produksi.

| Role | Email | Kata sandi | Cakupan lokasi |
| --- | --- | --- | --- |
| Super Admin | `admin@lokasi.local` | `Admin#2026` | Semua lokasi |
| Admin Gudang | `gudang@lokasi.local` | `Gudang#2026` | Semua lokasi |
| Supervisor | `supervisor@lokasi.local` | `Supervisor#2026` | Semua lokasi |
| Karyawan Counter | `kasir1@lokasi.local` | `Kasir#2026` | CT-01 — Counter 1 |
| Karyawan Counter | `kasir2@lokasi.local` | `Kasir#2026` | CT-02 — Counter 2 |

Seed juga membuat 1 gudang utama (`WH-01`), 4 counter (`CT-01` s.d. `CT-04`), 8 kategori, 3 satuan, 10 produk contoh beserta variannya, 3 pemasok (`SUP-001` s.d. `SUP-003`), serta stok demo: 5 penerimaan diposting (batch dengan harga beli berbeda untuk contoh FIFO, nomor seri IMEI 15 digit, stok minimum contoh), dan 2 transfer demo (`TRF-SEED-2601` menunggu persetujuan dengan nomor seri dipesan; `TRF-SEED-2602` dalam perjalanan). Seed bersifat idempotent: data yang sudah ada berdasarkan kode/email/SKU tidak ditimpa; blok stok & transfer demo hanya dibuat bila tabel `stock_receipts` masih kosong.

## Role dan hak akses

Empat role resmi (tersimpan di tabel `roles` dan dapat diubah lewat relasi `role_permissions`):

| Role | Ringkasan akses |
| --- | --- |
| `super_admin` (Super Admin) | Seluruh permission, mengelola pengguna, lokasi, katalog, pemasok, penerimaan, transfer (termasuk persetujuan & penerimaan), QR, serta seluruh operasi POS termasuk approval void. |
| `warehouse_admin` (Admin Gudang) | Dashboard, katalog & pemasok (baca/tulis), persediaan (baca/tulis: stok minimum), penerimaan (baca/tulis/posting), transfer (baca, ajukan, kirim, batal), QR (baca/buat label), lokasi & pengguna (baca), serta baca penjualan & reservasi. |
| `supervisor` (Supervisor) | Dashboard, katalog/pemasok/lokasi/pengguna (baca), persediaan & QR (baca), penerimaan (baca + `receipts:approve`), transfer (baca, setujui/tolak, terima), baca shift/penjualan/reservasi + void penjualan (`sales:void`) sebagai atasan penyetuju. |
| `counter_staff` (Karyawan Counter) | Dashboard, katalog & lokasi (baca), persediaan & QR (baca), transfer (baca, ajukan, terima), serta POS: buka/tutup shift, buat/baca penjualan, kelola reservasi — dibatasi pada lokasi yang ditugaskan. |

- Permission dihitung dari database pada setiap permintaan (tidak di-cache di token), sehingga perubahan role/lokasi langsung berlaku.
- `user_roles.location_id = NULL` berarti semua lokasi; Super Admin selalu memiliki akses semua lokasi; Karyawan Counter wajib ditempatkan pada lokasi tertentu.
- Role lama (`owner`, `admin`, `manager`, `staff`) dipetakan otomatis ke role baru dan kolom `users.role` lama sudah dihapus di migration 002.
- API dilindungi dua middleware: `server/middleware/auth.ts` (sesi) dan `server/middleware/rbac.ts` (permission per endpoint, **default-deny**). Endpoint baru wajib didaftarkan di peta aturan `server/utils/rbac.ts`.

## Keamanan autentikasi

- Sesi **server-side** dengan token opaque acak 256-bit di cookie `inventory_session` (`HttpOnly`, `SameSite=Lax`, `Secure` otomatis bila diakses via HTTPS). Database hanya menyimpan hash SHA-256 token di `user_sessions`.
- Umur sesi mengikuti `SESSION_TTL_HOURS`; cookie dan baris sesi kedaluwarsa bersamaan.
- Lockout: 5 percobaan gagal berturut-turut mengunci akun selama 15 menit.
- Menonaktifkan pengguna atau mengganti kata sandinya (oleh admin lain) langsung mencabut seluruh sesi pengguna tersebut.
- Kata sandi di-hash dengan `scrypt` (format `scrypt$saltHex$hashHex`); tidak pernah dikembalikan API atau ditulis ke audit log.
- Audit log mencatat login/logout, percobaan login gagal, serta create/update/deactivate katalog, lokasi, pengguna, pemasok, penerimaan (buat/ubah/hapus/posting), transfer (ajukan/setujui/tolak/kirim/terima/batal), stok minimum, pembuatan label QR, serta operasi POS (buka/tutup shift, buat/void penjualan, buat/selesaikan/batalkan reservasi).

## Modul dan halaman

| Halaman | Path | Permission |
| --- | --- | --- |
| Masuk | `/login` | publik (tamu) |
| Dashboard | `/` | `dashboard:read` |
| Produk (daftar, cari, filter, tambah/ubah, nonaktifkan, varian & harga) | `/products` | `products:read`, `products:write` |
| Kategori | `/categories` | `categories:read`, `categories:write` |
| Satuan | `/units` | `units:read`, `units:write` |
| Lokasi (gudang/counter) | `/locations` | `locations:read`, `locations:write` |
| Pengguna (akun, role, cakupan lokasi) | `/users` | `users:read`, `users:write` |
| Stok per lokasi (ringkasan, filter, atur stok minimum, tautan kartu stok) | `/inventory` | `inventory:read`, `inventory:write` |
| Kartu stok (mutasi penerimaan & transfer) | `/inventory/movements` | `inventory:read` |
| Penerimaan barang (daftar, buat, detail, ubah draft, hapus draft, posting) | `/receipts`, `/receipts/new`, `/receipts/:id`, `/receipts/:id/edit` | `receipts:read`, `receipts:write` |
| Transfer stok (daftar, ajukan, detail, setujui/tolak, kirim, terima, batalkan) | `/transfers`, `/transfers/new`, `/transfers/:id` | `transfers:read`, `transfers:write`, `transfers:approve`, `transfers:receive` |
| Nomor seri & IMEI (daftar, filter, pilih beberapa, cetak label QR) | `/serials` | `inventory:read`, `qr:read`, `qr:generate` |
| Pemasok | `/suppliers` | `suppliers:read`, `suppliers:write` |
| Kasir / POS (shift & daftar penjualan) | `/pos` | `shifts:read`, `sales:read`, `shifts:open`, `shifts:close` |
| Transaksi penjualan baru | `/pos/sales/new` | `sales:create` |
| Detail penjualan & void (approval atasan) | `/pos/sales/:id` | `sales:read`, `sales:void` |
| Reservasi 24 jam (daftar, buat, detail, selesaikan/batalkan) | `/pos/reservations`, `/pos/reservations/new`, `/pos/reservations/:id` | `reservations:read`, `reservations:write` |
| Akses ditolak | `/403` | terautentikasi |

Catatan perilaku penting:

- **Produk** selalu memiliki minimal satu varian. Varian yang dihapus dari formulir dinonaktifkan (bukan dihapus) agar riwayat tahap persediaan tetap utuh; minimal satu varian harus tetap aktif. SKU produk dan SKU varian unik global; nama varian unik per produk. Kode/SKU selalu dinormalisasi ke huruf besar.
- **Kategori/satuan** yang masih dipakai produk aktif tidak dapat dinonaktifkan.
- **Lokasi**: hanya boleh ada satu gudang utama aktif; lokasi yang masih ditugaskan ke pengguna aktif atau merupakan gudang utama aktif tidak dapat dinonaktifkan.
- **Pengguna**: Super Admin tidak dapat menonaktifkan akun sendiri atau melepas role Super Admin miliknya sendiri; sistem menolak menghapus Super Admin aktif terakhir; Karyawan Counter wajib memiliki lokasi; kombinasi role + lokasi yang sama tidak boleh duplikat.
- Semua daftar memakai pagination server-side, pencarian, filter status, serta state loading/error/kosong. Tidak ada tombol tanpa fungsi.

Catatan perilaku persediaan (Tahap 3):

- **Sumber kebenaran stok**: `inventory_stocks` (jumlah fisik & dipesan per varian per lokasi) dan `inventory_batches` (sisa per batch + harga beli untuk HPP FIFO). Setiap perubahan stok selalu disertai baris di `inventory_movements` (penerimaan, transfer keluar, transfer masuk) dan audit log dalam satu transaksi database.
- **Guard katalog**: produk/varian yang masih memiliki stok tidak dapat dinonaktifkan; pengaturan `is_serialized`/`is_batch_tracked` terkunci begitu produk memiliki riwayat batch; varian berstok tidak bisa dihapus/dinonaktifkan dari formulir produk.
- **Pemasok**: nonaktifkan bersifat soft delete; pemasok nonaktif tidak muncul di formulir penerimaan baru tetapi riwayatnya tetap tersimpan.
- **Penerimaan barang**: draft dapat dibuat, diubah, dan dihapus tanpa memengaruhi stok. Posting (hanya untuk draft) menambah batch, stok, nomor seri, dan mutasi. Aturan per varian: produk berserial wajib memiliki nomor seri sebanyak jumlah barang; produk non-serial tidak boleh mengirim nomor seri; produk dengan pelacakan batch wajib mencantumkan kode batch (bila kosong pada varian non-batch, kode batch otomatis `{nomor_penerimaan}-{baris}`). Nomor seri unik global (dinormalisasi huruf besar); duplikat ditolak `409 SERIAL_DUPLICATE`. Penerimaan yang sudah diposting terkunci. Tanggal terima menentukan urutan FIFO batch (`received_at` pukul 08:00 WIB).
- **Transfer stok** (`requested → approved → in_transit → received`, atau `rejected`/`cancelled`):
  - Pengajuan (`transfers:write`, pengguna harus punya akses ke lokasi asal **atau** tujuan) langsung mereservasi stok (`qty_reserved`) dan menandai nomor seri `reserved`.
  - Persetujuan/penolakan (`transfers:approve`, akses lokasi asal, **bukan pemohon yang sama**); penolakan wajib alasan dan melepas reservasi.
  - Pengiriman (`transfers:write`, akses lokasi asal, status `approved`): non-serial dikonsumsi FIFO; serial mengikuti batch milik nomor seri terpilih; layer batch & nilai HPP dicatat, nomor seri menjadi `in_transit` tanpa lokasi, mutasi `transfer_out` tercatat.
  - Penerimaan (`transfers:receive`, akses lokasi tujuan, status `in_transit`): tiap layer membuat batch baru di tujuan dengan harga pokok asal (`source_batch_id`, `source_transfer_id`), nomor seri kembali `in_stock` di lokasi tujuan, mutasi `transfer_in` tercatat.
  - Pembatalan (`transfers:write`, status `requested`/`approved`) melepas reservasi; transfer `in_transit` tidak dapat dibatalkan.
- **QR code**: isi QR adalah kode uppercase. Jenis target: `serial` (nomor seri), `variant` (SKU varian), `batch` (kode batch). Nomor seri & batch mengikuti cakupan lokasi pengguna. Label dapat dicetak satu per satu atau hingga 50 sekaligus melalui dialog cetak browser (area cetak khusus `#qr-print-area`).
- **Stok menipis/habis**: stok menipis bila `0 < qty_on_hand <= min_stock`, habis bila `qty_on_hand = 0` dan `min_stock > 0`. Batas minimum diatur per varian per lokasi.
- **Cakupan lokasi**: pengguna dengan lokasi terbatas hanya melihat/mengubah data lokasi dalam cakupannya; permintaan untuk lokasi di luar cakupan ditolak `403 LOCATION_FORBIDDEN`.

Catatan perilaku POS (Tahap 4):

- **Shift kasir**: hanya dapat dibuka di lokasi bertipe `counter` dan maksimal satu shift berstatus `open` per lokasi (dijaga unique partial index + transaksi `FOR UPDATE`). Menutup shift menghitung `ending_cash = starting_cash + total penjualan selesai (bukan void)` pada shift tersebut. Shift yang sudah ditutup tidak dapat ditutup ulang atau dibuka kembali.
- **Penjualan tanpa diskon**: harga satuan diambil dari `product_variants.selling_price` saat transaksi dan disimpan terkunci di `sale_items`; tidak ada field diskon. Penjualan wajib memakai shift aktif di lokasi yang sama. Stok fisik (`qty_on_hand`) berkurang, tetapi `qty_reserved` milik reservasi/transfer aktif tidak tersentuh — ketersediaan jual = `qty_on_hand - qty_reserved`.
- **Produk berserial** dijual per unit: setiap nomor seri menjadi satu baris `sale_items` (`quantity = 1`, `serial_id` terisi), nomor seri harus `in_stock` di lokasi tersebut dan tidak sedang dipesan transfer; status seri menjadi `sold`.
- **Void penjualan**: hanya untuk transaksi `completed`, shift masih `open`, pelaku void wajib punya `sales:void`, dan `approved_by` harus pengguna aktif lain (bukan pelaku) yang memiliki permission `sales:void` (atasan). Void mengembalikan stok, nomor seri kembali `in_stock`, mencatat mutasi `sale_void`, dan menolak void kedua (`409 SALE_STATE`) atau void setelah shift ditutup (`409 SHIFT_CLOSED`).
- **Reservasi 24 jam** (durasi 1–24 jam, default 24): mengunci harga per item di `reservation_items.unit_price_locked`, menambah `qty_reserved`, dan untuk produk berserial mengubah nomor seri menjadi `reserved` (dengan `reserved_transfer_id = NULL`). Reservasi aktif yang melewati `expires_at` otomatis menjadi `expired` dan melepas stok/seri saat daftar/detail/sale/reservasi diproses. Reservasi dapat diselesaikan (stok & reservasi dikonsumsi, seri menjadi `sold`, mutasi `sale`) atau dibatalkan (stok & seri dilepas). Reservasi tidak memerlukan shift aktif.
- **Dashboard kasir** (`/pos`) menampilkan status shift lokasi terpilih, aksi buka/tutup shift, dan daftar penjualan dengan pencarian, filter status/lokasi, serta pagination.

## Endpoint API

Semua respons error memakai bentuk konsisten `{ data: { code, message, fields? } }`.

| Method & path | Permission | Keterangan |
| --- | --- | --- |
| `GET /api/health` | publik | Cek layanan. |
| `POST /api/auth/login` | publik | Login, membuat sesi + cookie. |
| `GET /api/auth/me` | publik | Pengguna sesi saat ini atau `null`. |
| `POST /api/auth/logout` | publik | Mencabut sesi saat ini. |
| `GET /api/dashboard` | `dashboard:read` | Statistik sesuai permission & cakupan lokasi. |
| `GET/POST /api/products` | `products:read` / `products:write` | Daftar (`page`, `pageSize`, `q`, `category_id`, `status`) & tambah produk. |
| `GET/PUT/DELETE /api/products/:id` | `products:read` / `products:write` | Detail, ubah, nonaktifkan produk. |
| `GET/POST /api/categories`, `PUT/DELETE /api/categories/:id` | `categories:read` / `categories:write` | CRUD kategori. |
| `GET/POST /api/units`, `PUT/DELETE /api/units/:id` | `units:read` / `units:write` | CRUD satuan. |
| `GET/POST /api/locations`, `PUT/DELETE /api/locations/:id` | `locations:read` / `locations:write` | CRUD lokasi. |
| `GET/POST /api/users`, `GET/PUT /api/users/:id` | `users:read` / `users:write` | CRUD pengguna (nonaktifkan via `PUT` dengan `is_active: false`). |
| `GET /api/roles` | `users:read` | Daftar role beserta permission. |
| `GET/POST /api/suppliers`, `PUT/DELETE /api/suppliers/:id` | `suppliers:read` / `suppliers:write` | Daftar (`page`, `pageSize`, `q`, `status`) & CRUD pemasok (hapus = nonaktifkan). |
| `GET /api/inventory` | `inventory:read` | Daftar stok per varian × lokasi (`page`, `pageSize`, `q`, `location_id`, `category_id`, `stock_status`) + ringkasan. |
| `GET /api/inventory/summary` | `inventory:read` | Ringkasan persediaan untuk dashboard. |
| `GET /api/inventory/variants` | `inventory:read` | Pilihan varian aktif + seluruh lokasi aktif (dengan penanda `accessible`) untuk formulir penerimaan/transfer. |
| `GET /api/inventory/movements` | `inventory:read` | Kartu stok (`q`, `location_id`, `variant_id`, `movement_type`, `date_from`, `date_to`). |
| `GET /api/inventory/serials` | `inventory:read` | Daftar nomor seri (`q`, `location_id`, `variant_id`, `status`). |
| `PUT /api/inventory/min-stock` | `inventory:write` | Atur stok minimum per varian per lokasi. |
| `GET /api/qr/image` | `qr:read` | Gambar QR (`type=serial|variant|batch`, `code`) dalam bentuk data URL PNG + info label. |
| `POST /api/qr/labels` | `qr:generate` | Buat 1–50 label QR sekaligus (mencatat audit `qr.labels`). |
| `GET/POST /api/receipts` | `receipts:read` / `receipts:write` | Daftar penerimaan (`page`, `pageSize`, `q`, `status`, `location_id`, `supplier_id`) & buat draft. |
| `GET/PUT/DELETE /api/receipts/:id` | `receipts:read` / `receipts:write` | Detail, ubah draft, hapus draft (dokumen `posted` terkunci → 409). |
| `POST /api/receipts/:id/post` | `receipts:write` | Posting draft: menambah batch, stok, nomor seri, mutasi. |
| `GET/POST /api/transfers` | `transfers:read` / `transfers:write` | Daftar (`page`, `pageSize`, `q`, `status`, `location_id`) & ajukan transfer (reservasi stok/serial). |
| `GET /api/transfers/:id` | `transfers:read` | Detail transfer beserta item, nomor seri, dan layer batch. |
| `POST /api/transfers/:id/approve`, `/reject` | `transfers:approve` | Setujui / tolak (body `{ reason }`) transfer berstatus `requested`; bukan oleh pemohon. |
| `POST /api/transfers/:id/ship`, `/cancel` | `transfers:write` | Kirim transfer `approved` (FIFO/serial → `in_transit`) atau batalkan transfer `requested`/`approved`. |
| `POST /api/transfers/:id/receive` | `transfers:receive` | Terima transfer `in_transit` di lokasi tujuan (batch baru + stok masuk). |
| `GET/POST /api/shifts` | `shifts:read` / `shifts:open` | Daftar shift (`page`, `pageSize`, `q`, `status`, `location_id`) & buka shift (`location_id`, `starting_cash`, `notes`). |
| `GET /api/shifts/active` | `shifts:read` | Shift `open` aktif untuk `location_id` (atau `null`). |
| `GET /api/shifts/:id` | `shifts:read` | Detail shift beserta ringkasan penjualan. |
| `PUT /api/shifts/:id/close` | `shifts:close` | Tutup shift (`notes`), menghitung `ending_cash`. |
| `GET/POST /api/sales` | `sales:read` / `sales:create` | Daftar penjualan (`page`, `pageSize`, `q`, `status`, `location_id`, `date_from`, `date_to`) & buat penjualan (item, nomor seri untuk produk berserial). |
| `GET /api/sales/:id` | `sales:read` | Detail penjualan (item, nomor seri, info void). |
| `POST /api/sales/:id/void` | `sales:void` | Void penjualan (`reason`, `approved_by` atasan lain). |
| `GET/POST /api/reservations` | `reservations:read` / `reservations:write` | Daftar reservasi (`q`, `status`, `location_id`) & buat reservasi 24 jam (harga terkunci). |
| `GET /api/reservations/:id` | `reservations:read` | Detail reservasi + item harga terkunci + nomor seri. |
| `POST /api/reservations/:id/complete` | `reservations:write` | Selesaikan reservasi aktif (sebelum kedaluwarsa): konsumsi stok & seri. |
| `POST /api/reservations/:id/cancel` | `reservations:write` | Batalkan reservasi aktif: lepas cadangan stok & seri. |

## Script npm

| Script | Fungsi |
| --- | --- |
| `npm run dev` | Server pengembangan Nuxt. |
| `npm run build` / `npm run preview` | Build dan pratinjau produksi. |
| `npm run typecheck` | Pemeriksaan tipe Vue + TypeScript (`vue-tsc`). |
| `npm run db:start` / `db:stop` / `db:status` | Kontrol PostgreSQL lokal Windows (`scripts/db.ps1`). |
| `npm run db:migrate` / `db:migrate:test` | Menerapkan migration. |
| `npm run db:seed` / `db:seed:test` | Mengisi data awal. |

## Struktur proyek

- `pages/`, `layouts/`, `components/`, `composables/`, `middleware/`, `types/`, `utils/`: frontend Nuxt (UI bahasa Indonesia).
- `server/api/`: endpoint Nitro/H3.
- `server/middleware/`: autentikasi & RBAC API.
- `server/services/`: logika bisnis (auth, katalog, lokasi, pengguna, dashboard, pemasok, persediaan, penerimaan, transfer, QR, POS).
- `server/utils/`: koneksi PostgreSQL, password, HTTP helper, validasi zod, session, RBAC, audit.
- `database/migrations/`: migration SQL berurutan.
- `scripts/`: runner migration, seed, kontrol PostgreSQL lokal.

## Rencana tahap berikutnya

Belum diimplementasikan dan tidak muncul di navigasi sampai berfungsi:

- **Tahap 5 — Operasional**: stock opname (membekukan lokasi), penyesuaian stok, retur.
- **Tahap 6 — Pelaporan**: laporan penjualan, stok, laba, dan audit trail lanjutan.
- **Tahap 7 — Pengujian**: pengujian otomatis end-to-end dan hardening.
