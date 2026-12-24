-- 005: Point of Sale (Tahap 4).
--
-- Model POS:
-- - cash_register_shifts : satu shift aktif per lokasi (dibuka/ditutup kasir).
-- - sales                : transaksi penjualan tanpa diskon, terikat shift & lokasi.
-- - sale_items           : item penjualan (varian, qty, harga jual terkunci saat transaksi).
-- - reservations         : reservasi 24 jam dengan harga terkunci per item.
-- - reservation_items    : item reservasi (varian, qty, harga terkunci, opsi nomor seri).
-- - inventory_movements  : ditambahkan movement_type 'sale' dan 'sale_void'.

CREATE SEQUENCE IF NOT EXISTS pos_document_seq START 1;

-- ---------------------------------------------------------------------------
-- Shift kasir (satu aktif per lokasi)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cash_register_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  opened_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at timestamptz,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  starting_cash numeric(16, 2) NOT NULL DEFAULT 0 CHECK (starting_cash >= 0),
  ending_cash numeric(16, 2),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Hanya boleh ada satu shift terbuka per lokasi.
CREATE UNIQUE INDEX IF NOT EXISTS cash_register_shifts_one_open_per_location
  ON cash_register_shifts (location_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS cash_register_shifts_location_idx ON cash_register_shifts (location_id);
CREATE INDEX IF NOT EXISTS cash_register_shifts_status_idx ON cash_register_shifts (status, opened_at DESC);

-- ---------------------------------------------------------------------------
-- Penjualan (tanpa diskon)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_number text NOT NULL,
  shift_id uuid NOT NULL REFERENCES cash_register_shifts(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  sold_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  customer_name text,
  customer_phone text,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided')),
  total_amount numeric(16, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  payment_method text NOT NULL DEFAULT 'cash',
  voided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  voided_at timestamptz,
  void_reason text,
  void_approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  void_approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_number_idx ON sales (sale_number);
CREATE INDEX IF NOT EXISTS sales_location_idx ON sales (location_id);
CREATE INDEX IF NOT EXISTS sales_shift_idx ON sales (shift_id);
CREATE INDEX IF NOT EXISTS sales_status_idx ON sales (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- Item penjualan
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(14, 2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(16, 2) NOT NULL CHECK (line_total >= 0),
  serial_id uuid REFERENCES inventory_serials(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sale_items_sale_idx ON sale_items (sale_id);
CREATE INDEX IF NOT EXISTS sale_items_variant_idx ON sale_items (variant_id);
CREATE INDEX IF NOT EXISTS sale_items_serial_idx ON sale_items (serial_id) WHERE serial_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Reservasi 24 jam (harga terkunci per item)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_number text NOT NULL,
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  customer_name text NOT NULL CHECK (length(btrim(customer_name)) > 0),
  customer_phone text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'expired', 'cancelled')),
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS reservations_number_idx ON reservations (reservation_number);
CREATE INDEX IF NOT EXISTS reservations_location_idx ON reservations (location_id);
CREATE INDEX IF NOT EXISTS reservations_status_idx ON reservations (status, expires_at);

-- ---------------------------------------------------------------------------
-- Item reservasi
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reservation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price_locked numeric(14, 2) NOT NULL CHECK (unit_price_locked >= 0),
  line_total numeric(16, 2) NOT NULL CHECK (line_total >= 0),
  serial_id uuid REFERENCES inventory_serials(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reservation_items_reservation_idx ON reservation_items (reservation_id);
CREATE INDEX IF NOT EXISTS reservation_items_variant_idx ON reservation_items (variant_id);

-- ---------------------------------------------------------------------------
-- Perpanjang movement_type agar mencakup penjualan & void
-- (004 sudah mendefinisikan CHECK dengan sale/sale_void/return; tidak ada yang perlu diubah di sini)
-- ---------------------------------------------------------------------------
