-- 002: RBAC, perluasan pengguna & lokasi, sesi, dan audit log dasar.
-- Role lama (owner/admin/manager/staff) dipetakan ke role baru agar data lama tetap berfungsi.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Role & permission
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  name text NOT NULL,
  description text,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$'),
  name text NOT NULL,
  module text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id)
);

-- ---------------------------------------------------------------------------
-- Perluasan lokasi
-- ---------------------------------------------------------------------------
ALTER TABLE locations ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'counter';
ALTER TABLE locations ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE locations ADD CONSTRAINT locations_type_check CHECK (type IN ('warehouse', 'counter'));

-- Hanya boleh ada satu gudang aktif.
CREATE UNIQUE INDEX IF NOT EXISTS locations_one_active_warehouse
  ON locations ((type)) WHERE type = 'warehouse' AND is_active;

-- ---------------------------------------------------------------------------
-- Perluasan pengguna
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until timestamptz;

UPDATE users
SET name = COALESCE(NULLIF(initcap(replace(split_part(email, '@', 1), '.', ' ')), ''), 'Pengguna')
WHERE name IS NULL;
ALTER TABLE users ALTER COLUMN name SET NOT NULL;

-- ---------------------------------------------------------------------------
-- Penugasan role + cakupan lokasi
-- location_id NULL berarti seluruh lokasi.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  location_id uuid REFERENCES locations(id) ON DELETE CASCADE,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_roles_unique_assignment
  ON user_roles (user_id, role_id, COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE UNIQUE INDEX IF NOT EXISTS user_roles_one_primary
  ON user_roles (user_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS user_roles_role_idx ON user_roles (role_id);
CREATE INDEX IF NOT EXISTS user_roles_location_idx ON user_roles (location_id);

-- ---------------------------------------------------------------------------
-- Sesi server-side (token acak; hanya hash yang disimpan)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_sessions_user_active_idx
  ON user_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS user_sessions_expires_idx ON user_sessions (expires_at);

-- ---------------------------------------------------------------------------
-- Audit log dasar (login/logout dan perubahan data)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id bigserial PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  old_values jsonb,
  new_values jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_user_idx ON audit_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- Seed role sistem
-- ---------------------------------------------------------------------------
INSERT INTO roles (code, name, description, is_system) VALUES
  ('super_admin', 'Super Admin', 'Akses penuh ke seluruh sistem, pengguna, dan konfigurasi.', true),
  ('warehouse_admin', 'Admin Gudang', 'Mengelola produk, penerimaan barang, persediaan gudang, dan distribusi.', true),
  ('supervisor', 'Supervisor', 'Memantau operasional, menyetujui pengajuan, dan memeriksa laporan.', true),
  ('counter_staff', 'Karyawan Counter', 'Melayani penjualan, shift, reservasi, dan permintaan transfer di counter.', true)
ON CONFLICT (code) DO UPDATE
  SET name = EXCLUDED.name, description = EXCLUDED.description, is_system = EXCLUDED.is_system;

-- ---------------------------------------------------------------------------
-- Seed permission
-- ---------------------------------------------------------------------------
INSERT INTO permissions (code, name, module) VALUES
  ('dashboard:read', 'Lihat dashboard', 'Dashboard'),
  ('products:read', 'Lihat produk', 'Katalog'),
  ('products:write', 'Kelola produk', 'Katalog'),
  ('categories:read', 'Lihat kategori', 'Katalog'),
  ('categories:write', 'Kelola kategori', 'Katalog'),
  ('units:read', 'Lihat satuan', 'Katalog'),
  ('units:write', 'Kelola satuan', 'Katalog'),
  ('locations:read', 'Lihat lokasi', 'Organisasi'),
  ('locations:write', 'Kelola lokasi', 'Organisasi'),
  ('users:read', 'Lihat pengguna', 'Organisasi'),
  ('users:write', 'Kelola pengguna', 'Organisasi'),
  ('suppliers:read', 'Lihat pemasok', 'Persediaan'),
  ('suppliers:write', 'Kelola pemasok', 'Persediaan'),
  ('inventory:read', 'Lihat persediaan', 'Persediaan'),
  ('inventory:write', 'Kelola persediaan', 'Persediaan'),
  ('qr:read', 'Lihat QR Code', 'Persediaan'),
  ('qr:generate', 'Buat QR Code', 'Persediaan'),
  ('receipts:read', 'Lihat penerimaan barang', 'Persediaan'),
  ('receipts:write', 'Kelola penerimaan barang', 'Persediaan'),
  ('receipts:approve', 'Setujui penerimaan barang', 'Persediaan'),
  ('transfers:read', 'Lihat transfer stok', 'Persediaan'),
  ('transfers:write', 'Buat transfer stok', 'Persediaan'),
  ('transfers:approve', 'Setujui transfer stok', 'Persediaan'),
  ('transfers:receive', 'Konfirmasi terima transfer', 'Persediaan'),
  ('sales:read', 'Lihat penjualan', 'Penjualan'),
  ('sales:create', 'Buat transaksi penjualan', 'Penjualan'),
  ('sales:void', 'Batalkan transaksi', 'Penjualan'),
  ('sales:return', 'Proses retur', 'Penjualan'),
  ('reservations:read', 'Lihat reservasi', 'Penjualan'),
  ('reservations:write', 'Kelola reservasi', 'Penjualan'),
  ('shifts:read', 'Lihat shift', 'Kasir'),
  ('shifts:open', 'Buka shift', 'Kasir'),
  ('shifts:close', 'Tutup shift', 'Kasir'),
  ('opname:read', 'Lihat stock opname', 'Persediaan'),
  ('opname:write', 'Lakukan stock opname', 'Persediaan'),
  ('opname:approve', 'Setujui stock opname', 'Persediaan'),
  ('adjustments:read', 'Lihat penyesuaian stok', 'Persediaan'),
  ('adjustments:write', 'Ajukan penyesuaian stok', 'Persediaan'),
  ('adjustments:approve', 'Setujui penyesuaian stok', 'Persediaan'),
  ('reports:read', 'Lihat laporan', 'Laporan'),
  ('reports:profit', 'Lihat laporan laba', 'Laporan'),
  ('audit:read', 'Lihat audit trail', 'Sistem'),
  ('settings:read', 'Lihat pengaturan', 'Sistem'),
  ('settings:write', 'Kelola pengaturan', 'Sistem')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, module = EXCLUDED.module;

-- Super Admin: seluruh permission.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'super_admin'
ON CONFLICT DO NOTHING;

-- Admin Gudang.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'dashboard:read', 'products:read', 'products:write', 'categories:read', 'categories:write',
  'units:read', 'units:write', 'locations:read', 'suppliers:read', 'suppliers:write',
  'inventory:read', 'inventory:write', 'qr:read', 'qr:generate', 'receipts:read', 'receipts:write',
  'transfers:read', 'transfers:write', 'sales:read', 'reservations:read', 'opname:read',
  'opname:write', 'adjustments:read', 'adjustments:write', 'reports:read', 'settings:read'
]) WHERE r.code = 'warehouse_admin'
ON CONFLICT DO NOTHING;

-- Supervisor.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'dashboard:read', 'products:read', 'categories:read', 'units:read', 'locations:read', 'users:read',
  'suppliers:read', 'inventory:read', 'qr:read', 'receipts:read', 'receipts:approve',
  'transfers:read', 'transfers:approve', 'transfers:receive', 'sales:read', 'sales:void', 'sales:return',
  'reservations:read', 'shifts:read', 'opname:read', 'opname:approve', 'adjustments:read',
  'adjustments:approve', 'reports:read', 'reports:profit', 'audit:read', 'settings:read'
]) WHERE r.code = 'supervisor'
ON CONFLICT DO NOTHING;

-- Karyawan Counter.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'dashboard:read', 'products:read', 'categories:read', 'units:read', 'locations:read',
  'inventory:read', 'qr:read', 'transfers:read', 'transfers:write', 'transfers:receive',
  'sales:read', 'sales:create', 'reservations:read', 'reservations:write', 'shifts:read',
  'shifts:open', 'shifts:close', 'opname:read', 'opname:write', 'adjustments:read',
  'adjustments:write', 'reports:read'
]) WHERE r.code = 'counter_staff'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Migrasi pengguna lama ke user_roles, lalu hapus kolom role lama.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'role'
  ) THEN
    INSERT INTO user_roles (user_id, role_id, location_id, is_primary)
    SELECT u.id,
           r.id,
           NULL,
           true
    FROM users u
    JOIN roles r ON r.code = CASE u.role
      WHEN 'owner' THEN 'super_admin'
      WHEN 'admin' THEN 'warehouse_admin'
      WHEN 'manager' THEN 'supervisor'
      WHEN 'staff' THEN 'counter_staff'
      ELSE NULL
    END
    WHERE NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id);

    ALTER TABLE users DROP COLUMN role;
  END IF;
END $$;
