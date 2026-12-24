-- 004: Persediaan — pemasok, penerimaan barang, batch FIFO, stok per lokasi, nomor seri, transfer stok.
--
-- Model persediaan:
-- - inventory_batches   : lapisan/lot stok dengan HPP per unit; pemakaian FIFO berdasarkan received_at.
-- - inventory_stocks    : agregat per (varian, lokasi): stok fisik, stok dipesan (reservasi transfer), stok minimum.
-- - inventory_serials   : satu baris per unit produk berserial (IMEI/nomor seri), terikat ke batch & lokasi.
-- - inventory_movements : kartu stok (mutasi masuk/keluar) untuk audit & penelusuran.
-- - stock_receipts      : dokumen penerimaan barang dari pemasok (draft -> posted menambah stok).
-- - stock_transfers     : transfer antar lokasi dengan alur penuh: requested -> approved -> in_transit -> received
--                         (atau rejected / cancelled). Stok dipesan saat pengajuan, dikeluarkan saat dikirim,
--                         dan diterima ke batch baru di lokasi tujuan.

CREATE SEQUENCE IF NOT EXISTS inventory_document_seq START 1;

-- ---------------------------------------------------------------------------
-- Pemasok
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (code = upper(btrim(code)) AND length(btrim(code)) > 0),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  contact_person text,
  phone text,
  email text,
  address text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_code_idx ON suppliers (code);

-- ---------------------------------------------------------------------------
-- Penerimaan barang
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number text NOT NULL,
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  receipt_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted')),
  notes text,
  total_cost numeric(16, 2) NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_receipts_posted_check CHECK (status <> 'posted' OR posted_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_receipts_number_idx ON stock_receipts (receipt_number);
CREATE INDEX IF NOT EXISTS stock_receipts_location_idx ON stock_receipts (location_id);
CREATE INDEX IF NOT EXISTS stock_receipts_supplier_idx ON stock_receipts (supplier_id);
CREATE INDEX IF NOT EXISTS stock_receipts_status_idx ON stock_receipts (status, created_at DESC);

CREATE TABLE IF NOT EXISTS stock_receipt_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id uuid NOT NULL REFERENCES stock_receipts(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  batch_code text,
  expiry_date date,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14, 2) NOT NULL CHECK (unit_cost >= 0),
  line_total numeric(16, 2) NOT NULL CHECK (line_total >= 0),
  serial_numbers text[] NOT NULL DEFAULT '{}'::text[],
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_receipt_items_receipt_idx ON stock_receipt_items (receipt_id, sort_order);
CREATE INDEX IF NOT EXISTS stock_receipt_items_variant_idx ON stock_receipt_items (variant_id);

-- ---------------------------------------------------------------------------
-- Transfer stok (header dibuat lebih dulu karena direferensikan batch & serial)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_number text NOT NULL,
  from_location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  to_location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'approved', 'in_transit', 'received', 'rejected', 'cancelled')),
  notes text,
  rejection_reason text,
  total_cost numeric(16, 2) NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejected_by uuid REFERENCES users(id) ON DELETE SET NULL,
  rejected_at timestamptz,
  shipped_by uuid REFERENCES users(id) ON DELETE SET NULL,
  shipped_at timestamptz,
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_transfers_different_locations CHECK (from_location_id <> to_location_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_transfers_number_idx ON stock_transfers (transfer_number);
CREATE INDEX IF NOT EXISTS stock_transfers_from_idx ON stock_transfers (from_location_id);
CREATE INDEX IF NOT EXISTS stock_transfers_to_idx ON stock_transfers (to_location_id);
CREATE INDEX IF NOT EXISTS stock_transfers_status_idx ON stock_transfers (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- Batch / lapisan FIFO
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  batch_code text NOT NULL CHECK (length(btrim(batch_code)) > 0),
  supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  receipt_item_id uuid REFERENCES stock_receipt_items(id) ON DELETE SET NULL,
  source_batch_id uuid REFERENCES inventory_batches(id) ON DELETE SET NULL,
  source_transfer_id uuid REFERENCES stock_transfers(id) ON DELETE SET NULL,
  unit_cost numeric(14, 2) NOT NULL CHECK (unit_cost >= 0),
  qty_in integer NOT NULL CHECK (qty_in > 0),
  qty_remaining integer NOT NULL CHECK (qty_remaining >= 0),
  expiry_date date,
  received_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_batches_qty_check CHECK (qty_remaining <= qty_in)
);
-- Indeks FIFO: batch dengan sisa stok diurutkan dari yang paling lama diterima.
CREATE INDEX IF NOT EXISTS inventory_batches_fifo_idx
  ON inventory_batches (variant_id, location_id, received_at, created_at) WHERE qty_remaining > 0;
CREATE INDEX IF NOT EXISTS inventory_batches_receipt_item_idx ON inventory_batches (receipt_item_id);
CREATE INDEX IF NOT EXISTS inventory_batches_transfer_idx ON inventory_batches (source_transfer_id);
CREATE INDEX IF NOT EXISTS inventory_batches_location_idx ON inventory_batches (location_id, variant_id);

-- ---------------------------------------------------------------------------
-- Stok agregat per varian per lokasi
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_stocks (
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  qty_on_hand integer NOT NULL DEFAULT 0 CHECK (qty_on_hand >= 0),
  qty_reserved integer NOT NULL DEFAULT 0 CHECK (qty_reserved >= 0),
  min_stock integer NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (variant_id, location_id),
  CONSTRAINT inventory_stocks_reserved_check CHECK (qty_reserved <= qty_on_hand)
);
CREATE INDEX IF NOT EXISTS inventory_stocks_location_idx ON inventory_stocks (location_id);

-- ---------------------------------------------------------------------------
-- Nomor seri / IMEI
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_serials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  serial_number text NOT NULL CHECK (serial_number = upper(btrim(serial_number)) AND length(btrim(serial_number)) > 0),
  batch_id uuid REFERENCES inventory_batches(id) ON DELETE SET NULL,
  location_id uuid REFERENCES locations(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock', 'reserved', 'in_transit', 'sold')),
  reserved_transfer_id uuid REFERENCES stock_transfers(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_serials_location_check CHECK (status = 'in_transit' OR location_id IS NOT NULL),
  CONSTRAINT inventory_serials_reservation_check CHECK (
    (status = 'reserved' AND reserved_transfer_id IS NOT NULL)
    OR (status <> 'reserved' AND reserved_transfer_id IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS inventory_serials_number_idx ON inventory_serials (serial_number);
CREATE INDEX IF NOT EXISTS inventory_serials_variant_idx ON inventory_serials (variant_id, location_id, status);
CREATE INDEX IF NOT EXISTS inventory_serials_location_idx ON inventory_serials (location_id, status);
CREATE INDEX IF NOT EXISTS inventory_serials_transfer_idx ON inventory_serials (reserved_transfer_id);

-- ---------------------------------------------------------------------------
-- Item transfer, serial terpilih, dan lapisan batch yang dikonsumsi
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_transfer_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id uuid NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_transfer_items_unique_variant UNIQUE (transfer_id, variant_id)
);
CREATE INDEX IF NOT EXISTS stock_transfer_items_transfer_idx ON stock_transfer_items (transfer_id, sort_order);

CREATE TABLE IF NOT EXISTS stock_transfer_item_serials (
  transfer_item_id uuid NOT NULL REFERENCES stock_transfer_items(id) ON DELETE CASCADE,
  serial_id uuid NOT NULL REFERENCES inventory_serials(id) ON DELETE RESTRICT,
  serial_number text NOT NULL,
  PRIMARY KEY (transfer_item_id, serial_id)
);

CREATE TABLE IF NOT EXISTS stock_transfer_item_layers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_item_id uuid NOT NULL REFERENCES stock_transfer_items(id) ON DELETE CASCADE,
  source_batch_id uuid REFERENCES inventory_batches(id) ON DELETE SET NULL,
  destination_batch_id uuid REFERENCES inventory_batches(id) ON DELETE SET NULL,
  batch_code text NOT NULL,
  unit_cost numeric(14, 2) NOT NULL CHECK (unit_cost >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  expiry_date date,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_transfer_item_layers_item_idx ON stock_transfer_item_layers (transfer_item_id, sort_order);

-- ---------------------------------------------------------------------------
-- Kartu stok / mutasi persediaan
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  batch_id uuid REFERENCES inventory_batches(id) ON DELETE SET NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('receipt', 'transfer_out', 'transfer_in', 'adjustment', 'opname', 'sale', 'sale_void', 'return')),
  quantity_delta integer NOT NULL CHECK (quantity_delta <> 0),
  unit_cost numeric(14, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  value_delta numeric(16, 2) NOT NULL DEFAULT 0,
  reference_type text,
  reference_id uuid,
  reference_number text,
  serial_number text,
  notes text,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inventory_movements_stock_idx ON inventory_movements (variant_id, location_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_movements_location_idx ON inventory_movements (location_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_movements_reference_idx ON inventory_movements (reference_type, reference_id);
