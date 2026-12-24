import pg from 'pg'
import 'dotenv/config'
import { hashPassword } from '../server/utils/password'

/**
 * Seed data awal yang idempotent.
 * - 1 gudang utama + 4 counter
 * - 5 akun demo (satu per role utama, dua karyawan counter)
 * - kategori, satuan, dan 10 produk contoh beserta varian
 * - 3 pemasok contoh + stok demo (penerimaan diposting, nomor seri, stok minimum, 2 transfer)
 *
 * Jalankan: npm run db:seed (atau npm run db:seed:test untuk database uji).
 * Data yang sudah ada (berdasarkan kode/email/SKU) tidak ditimpa.
 * Stok demo hanya dibuat bila tabel stock_receipts masih kosong.
 */

const useTestDatabase = process.argv.includes('--test')
const connectionString = useTestDatabase ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL
if (!connectionString) {
  throw new Error(useTestDatabase ? 'TEST_DATABASE_URL belum dikonfigurasi' : 'DATABASE_URL belum dikonfigurasi')
}

const locationsSeed = [
  { code: 'WH-01', name: 'Gudang Utama', type: 'warehouse', address: 'Jl. Pergudangan No. 1, Jakarta', phone: '021-5550101' },
  { code: 'CT-01', name: 'Counter 1', type: 'counter', address: 'Jl. Merdeka No. 10, Jakarta', phone: '021-5550102' },
  { code: 'CT-02', name: 'Counter 2', type: 'counter', address: 'Jl. Sudirman No. 22, Jakarta', phone: '021-5550103' },
  { code: 'CT-03', name: 'Counter 3', type: 'counter', address: 'Jl. Gatot Subroto No. 5, Jakarta', phone: '021-5550104' },
  { code: 'CT-04', name: 'Counter 4', type: 'counter', address: 'Jl. Thamrin No. 8, Jakarta', phone: '021-5550105' },
]

const categoriesSeed = [
  { code: 'HP', name: 'Smartphone', description: 'Ponsel dan perangkat pintar berserial unik.' },
  { code: 'ACC', name: 'Aksesori HP', description: 'Pelindung layar, casing, dan aksesori pendamping.' },
  { code: 'AUDIO', name: 'TWS & Headset', description: 'Earphone TWS dan headset.' },
  { code: 'SPR', name: 'Sparepart', description: 'Suku cadang perangkat seperti LCD dan baterai.' },
  { code: 'CHG', name: 'Charger & Kabel', description: 'Charger, adaptor, dan kabel data.' },
  { code: 'VCR', name: 'Kartu Voucher', description: 'Voucher internet, pulsa, dan layanan digital.' },
  { code: 'SIM', name: 'Kartu SIM', description: 'Kartu perdana dan SIM card.' },
  { code: 'ELK', name: 'Elektronik Lain', description: 'Produk elektronik pendukung lainnya.' },
]

const unitsSeed = [
  { code: 'UNIT', name: 'Unit', symbol: 'unit' },
  { code: 'PCS', name: 'Pieces', symbol: 'pcs' },
  { code: 'BOX', name: 'Box', symbol: 'box' },
]

const usersSeed = [
  { email: 'admin@lokasi.local', name: 'Super Admin', phone: '0812-0000-0001', password: 'Admin#2026', role: 'super_admin', location: null },
  { email: 'gudang@lokasi.local', name: 'Admin Gudang', phone: '0812-0000-0002', password: 'Gudang#2026', role: 'warehouse_admin', location: null },
  { email: 'supervisor@lokasi.local', name: 'Supervisor Operasional', phone: '0812-0000-0003', password: 'Supervisor#2026', role: 'supervisor', location: null },
  { email: 'kasir1@lokasi.local', name: 'Kasir Counter 1', phone: '0812-0000-0004', password: 'Kasir#2026', role: 'counter_staff', location: 'CT-01' },
  { email: 'kasir2@lokasi.local', name: 'Kasir Counter 2', phone: '0812-0000-0005', password: 'Kasir#2026', role: 'counter_staff', location: 'CT-02' },
]

interface ProductSeed {
  sku: string
  name: string
  category: string
  unit: string
  description: string
  serialized?: boolean
  batch?: boolean
  variants: Array<{ sku: string; name: string; cost: number; price: number }>
}

const productsSeed: ProductSeed[] = [
  {
    sku: 'HP-SAM-A56', name: 'Samsung Galaxy A56 5G', category: 'HP', unit: 'UNIT', serialized: true,
    description: 'Smartphone 5G dengan layar Super AMOLED dan kamera 50MP.',
    variants: [
      { sku: 'HP-SAM-A56-8-256', name: '8GB / 256GB', cost: 5_400_000, price: 5_999_000 },
      { sku: 'HP-SAM-A56-12-256', name: '12GB / 256GB', cost: 6_000_000, price: 6_599_000 },
    ],
  },
  {
    sku: 'HP-XIA-RN14', name: 'Xiaomi Redmi Note 14 5G', category: 'HP', unit: 'UNIT', serialized: true,
    description: 'Smartphone kelas menengah dengan baterai 5.000mAh.',
    variants: [{ sku: 'HP-XIA-RN14-8-256', name: '8GB / 256GB', cost: 3_200_000, price: 3_599_000 }],
  },
  {
    sku: 'ACC-TG-9H', name: 'Tempered Glass 9H', category: 'ACC', unit: 'PCS',
    description: 'Pelindung layar kaca tempered 9H.',
    variants: [{ sku: 'ACC-TG-9H-UNI', name: 'Universal 6.1–6.7 inci', cost: 12_000, price: 35_000 }],
  },
  {
    sku: 'AUD-BAS-E3', name: 'Baseus Bowie E3 TWS', category: 'AUDIO', unit: 'PCS',
    description: 'TWS dengan Bluetooth 5.3 dan case pengisian daya.',
    variants: [{ sku: 'AUD-BAS-E3-BLK', name: 'Hitam', cost: 210_000, price: 289_000 }],
  },
  {
    sku: 'CHG-ANK-20W', name: 'Anker PowerPort III 20W', category: 'CHG', unit: 'PCS',
    description: 'Charger cepat 20W dengan port USB-C.',
    variants: [
      { sku: 'CHG-ANK-20W-BLK', name: 'Hitam', cost: 145_000, price: 199_000 },
      { sku: 'CHG-ANK-20W-WHT', name: 'Putih', cost: 145_000, price: 199_000 },
    ],
  },
  {
    sku: 'SPR-LCD-IP11', name: 'LCD iPhone 11 OEM', category: 'SPR', unit: 'PCS', serialized: true,
    description: 'Modul layar pengganti iPhone 11 kualitas OEM.',
    variants: [{ sku: 'SPR-LCD-IP11-OEM', name: 'OEM', cost: 420_000, price: 650_000 }],
  },
  {
    sku: 'VCR-NET-50GB', name: 'Voucher Internet 50GB', category: 'VCR', unit: 'PCS', batch: true,
    description: 'Voucher paket internet 50GB dengan masa aktif 30 hari.',
    variants: [{ sku: 'VCR-NET-50GB-STD', name: '30 Hari', cost: 85_000, price: 110_000 }],
  },
  {
    sku: 'SIM-TSEL-PRD', name: 'Kartu Perdana Telkomsel', category: 'SIM', unit: 'PCS', serialized: true, batch: true,
    description: 'Kartu perdana prabayar dengan paket data perdana.',
    variants: [{ sku: 'SIM-TSEL-PRD-STD', name: 'Perdana', cost: 15_000, price: 25_000 }],
  },
  {
    sku: 'ELK-PB-10K', name: 'Power Bank 10.000mAh', category: 'ELK', unit: 'PCS',
    description: 'Power bank fast charging 22.5W.',
    variants: [
      { sku: 'ELK-PB-10K-BLK', name: 'Hitam', cost: 135_000, price: 185_000 },
      { sku: 'ELK-PB-10K-WHT', name: 'Putih', cost: 135_000, price: 185_000 },
    ],
  },
  {
    sku: 'ELK-KBL-C', name: 'Kabel Data USB-C 1m', category: 'ELK', unit: 'PCS',
    description: 'Kabel data USB-C 1 meter, mendukung pengisian cepat 60W.',
    variants: [{ sku: 'ELK-KBL-C-1M', name: '1 Meter', cost: 12_000, price: 29_000 }],
  },
]

const suppliersSeed = [
  {
    code: 'SUP-001', name: 'PT Sinar Teknologi Distribusi', contact_person: 'Andi Wijaya', phone: '021-5550201',
    email: 'sales@sinartek.local', address: 'Jl. Industri Raya No. 12, Jakarta', notes: 'Distributor utama smartphone & elektronik.',
  },
  {
    code: 'SUP-002', name: 'CV Mitra Aksesori Nusantara', contact_person: 'Rina Kartika', phone: '021-5550202',
    email: 'order@mitraaksesori.local', address: 'Jl. Mangga Dua Raya No. 8, Jakarta', notes: 'Aksesori HP, TWS, charger, dan pelindung layar.',
  },
  {
    code: 'SUP-003', name: 'PT Digital Voucher Indonesia', contact_person: 'Budi Santoso', phone: '021-5550203',
    email: 'partner@digitalvoucher.local', address: 'Jl. Kuningan Barat No. 3, Jakarta', notes: 'Voucher internet dan kartu perdana.',
  },
]

function round2(value: number) {
  return Math.round(value * 100) / 100
}

function imeiBatch(base: string, start: number, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${base}${String(start + index).padStart(3, '0')}`)
}

interface SeedReceiptItem {
  sku: string
  quantity: number
  unitCost: number
  batchCode?: string
  expiryDate?: string
  serials?: string[]
}

interface SeedReceipt {
  number: string
  locationCode: string
  supplierCode: string
  date: string
  notes: string
  items: SeedReceiptItem[]
}

const demoReceipts: SeedReceipt[] = [
  {
    number: 'RCV-SEED-2601', locationCode: 'WH-01', supplierCode: 'SUP-001', date: '2026-01-05',
    notes: 'Stok awal Januari — pengiriman pertama.',
    items: [
      { sku: 'HP-SAM-A56-8-256', quantity: 5, unitCost: 5_400_000, serials: imeiBatch('356789012345', 1, 5) },
      { sku: 'HP-XIA-RN14-8-256', quantity: 3, unitCost: 3_200_000, serials: imeiBatch('356789012346', 1, 3) },
      { sku: 'ACC-TG-9H-UNI', quantity: 40, unitCost: 12_000, batchCode: 'TG-2601A' },
      { sku: 'CHG-ANK-20W-BLK', quantity: 15, unitCost: 145_000, batchCode: 'CHG-2601A' },
      { sku: 'ELK-PB-10K-BLK', quantity: 8, unitCost: 135_000, batchCode: 'PB-2601A' },
      { sku: 'AUD-BAS-E3-BLK', quantity: 10, unitCost: 210_000, batchCode: 'AUD-2601A' },
    ],
  },
  {
    number: 'RCV-SEED-2602', locationCode: 'WH-01', supplierCode: 'SUP-002', date: '2026-02-10',
    notes: 'Restock Februari — harga beli naik untuk contoh FIFO.',
    items: [
      { sku: 'HP-SAM-A56-8-256', quantity: 4, unitCost: 5_550_000, serials: imeiBatch('356789012347', 1, 4) },
      { sku: 'ACC-TG-9H-UNI', quantity: 60, unitCost: 11_500, batchCode: 'TG-2602A' },
      { sku: 'ELK-KBL-C-1M', quantity: 50, unitCost: 11_000, batchCode: 'KBL-2602A' },
    ],
  },
  {
    number: 'RCV-SEED-2603', locationCode: 'WH-01', supplierCode: 'SUP-003', date: '2026-02-12',
    notes: 'Voucher internet dan kartu perdana.',
    items: [
      { sku: 'VCR-NET-50GB-STD', quantity: 30, unitCost: 85_000, batchCode: 'VCR-2602A', expiryDate: '2026-12-31' },
      { sku: 'SIM-TSEL-PRD-STD', quantity: 20, unitCost: 14_500, batchCode: 'SIM-2602A', expiryDate: '2026-09-30', serials: imeiBatch('896201234567', 1, 20) },
    ],
  },
  {
    number: 'RCV-SEED-2604', locationCode: 'CT-01', supplierCode: 'SUP-002', date: '2026-02-15',
    notes: 'Stok awal Counter 1.',
    items: [
      { sku: 'AUD-BAS-E3-BLK', quantity: 6, unitCost: 210_000, batchCode: 'AUD-2602A' },
      { sku: 'ACC-TG-9H-UNI', quantity: 25, unitCost: 12_500, batchCode: 'TG-CT01-01' },
      { sku: 'CHG-ANK-20W-WHT', quantity: 10, unitCost: 146_000, batchCode: 'CHG-CT01-01' },
    ],
  },
  {
    number: 'RCV-SEED-2605', locationCode: 'CT-02', supplierCode: 'SUP-001', date: '2026-02-20',
    notes: 'Stok awal Counter 2.',
    items: [
      { sku: 'HP-XIA-RN14-8-256', quantity: 2, unitCost: 3_250_000, serials: imeiBatch('356789012348', 1, 2) },
      { sku: 'ELK-PB-10K-WHT', quantity: 5, unitCost: 137_500, batchCode: 'PB-CT02-01' },
      { sku: 'VCR-NET-50GB-STD', quantity: 20, unitCost: 86_000, batchCode: 'VCR-CT02-01', expiryDate: '2026-12-31' },
    ],
  },
]

const demoMinStocks: Array<{ locationCode: string; sku: string; minStock: number }> = [
  { locationCode: 'WH-01', sku: 'HP-SAM-A56-8-256', minStock: 5 },
  { locationCode: 'WH-01', sku: 'HP-XIA-RN14-8-256', minStock: 2 },
  { locationCode: 'WH-01', sku: 'ACC-TG-9H-UNI', minStock: 30 },
  { locationCode: 'WH-01', sku: 'CHG-ANK-20W-BLK', minStock: 20 },
  { locationCode: 'WH-01', sku: 'CHG-ANK-20W-WHT', minStock: 3 },
  { locationCode: 'WH-01', sku: 'ELK-PB-10K-BLK', minStock: 2 },
  { locationCode: 'WH-01', sku: 'VCR-NET-50GB-STD', minStock: 10 },
  { locationCode: 'WH-01', sku: 'SIM-TSEL-PRD-STD', minStock: 5 },
  { locationCode: 'WH-01', sku: 'ELK-KBL-C-1M', minStock: 10 },
  { locationCode: 'CT-01', sku: 'AUD-BAS-E3-BLK', minStock: 5 },
  { locationCode: 'CT-01', sku: 'ACC-TG-9H-UNI', minStock: 10 },
  { locationCode: 'CT-01', sku: 'CHG-ANK-20W-WHT', minStock: 4 },
  { locationCode: 'CT-02', sku: 'HP-XIA-RN14-8-256', minStock: 3 },
  { locationCode: 'CT-02', sku: 'ELK-PB-10K-WHT', minStock: 2 },
  { locationCode: 'CT-02', sku: 'VCR-NET-50GB-STD', minStock: 5 },
]

async function lookupId(client: pg.PoolClient, table: 'locations' | 'suppliers' | 'product_variants', column: 'code' | 'sku', value: string): Promise<string> {
  const result = await client.query<{ id: string }>(`SELECT id FROM ${table} WHERE ${column} = $1`, [value])
  if (!result.rows[0]) throw new Error(`Data seed ${table}.${value} tidak ditemukan`)
  return result.rows[0].id
}

async function lookupVariant(client: pg.PoolClient, sku: string) {
  const result = await client.query<{
    id: string; product_name: string; is_serialized: boolean; is_batch_tracked: boolean
  }>(
    `SELECT v.id, p.name AS product_name, p.is_serialized, p.is_batch_tracked
     FROM product_variants v JOIN products p ON p.id = v.product_id
     WHERE v.sku = $1`,
    [sku],
  )
  if (!result.rows[0]) throw new Error(`Varian seed ${sku} tidak ditemukan`)
  return result.rows[0]
}

async function seedPostedReceipt(client: pg.PoolClient, actorId: string | null, input: SeedReceipt) {
  const locationId = await lookupId(client, 'locations', 'code', input.locationCode)
  const supplierId = await lookupId(client, 'suppliers', 'code', input.supplierCode)
  const total = round2(input.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0))
  const receiptResult = await client.query<{ id: string }>(
    `INSERT INTO stock_receipts
       (receipt_number, location_id, supplier_id, receipt_date, status, notes, total_cost, created_by, posted_by, posted_at)
     VALUES ($1, $2, $3, $4, 'posted', $5, $6, $7, $7, ($4::date + time '17:00') AT TIME ZONE 'Asia/Jakarta')
     RETURNING id`,
    [input.number, locationId, supplierId, input.date, input.notes, total, actorId],
  )
  const receiptId = receiptResult.rows[0]!.id

  for (let index = 0; index < input.items.length; index += 1) {
    const item = input.items[index]!
    const variant = await lookupVariant(client, item.sku)
    const batchCode = item.batchCode ?? `${input.number}-${String(index + 1).padStart(2, '0')}`
    const lineTotal = round2(item.quantity * item.unitCost)
    const serials = item.serials ?? []

    const itemResult = await client.query<{ id: string }>(
      `INSERT INTO stock_receipt_items
         (receipt_id, variant_id, batch_code, expiry_date, quantity, unit_cost, line_total, serial_numbers, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9)
       RETURNING id`,
      [receiptId, variant.id, batchCode, item.expiryDate ?? null, item.quantity, item.unitCost, lineTotal, serials, index],
    )
    const batchResult = await client.query<{ id: string }>(
      `INSERT INTO inventory_batches
         (variant_id, location_id, batch_code, supplier_id, receipt_item_id, unit_cost, qty_in, qty_remaining, expiry_date, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, ($9::date + time '08:00') AT TIME ZONE 'Asia/Jakarta')
       RETURNING id`,
      [variant.id, locationId, batchCode, supplierId, itemResult.rows[0]!.id, item.unitCost, item.quantity, item.expiryDate ?? null, input.date],
    )
    const batchId = batchResult.rows[0]!.id

    await client.query(
      `INSERT INTO inventory_stocks (variant_id, location_id, qty_on_hand, qty_reserved, min_stock, updated_at)
       VALUES ($1, $2, $3, 0, 0, now())
       ON CONFLICT (variant_id, location_id)
       DO UPDATE SET qty_on_hand = inventory_stocks.qty_on_hand + EXCLUDED.qty_on_hand, updated_at = now()`,
      [variant.id, locationId, item.quantity],
    )
    for (const serial of serials) {
      await client.query(
        `INSERT INTO inventory_serials (variant_id, serial_number, batch_id, location_id, status, received_at)
         VALUES ($1, $2, $3, $4, 'in_stock', ($5::date + time '08:00') AT TIME ZONE 'Asia/Jakarta')`,
        [variant.id, serial, batchId, locationId, input.date],
      )
    }
    await client.query(
      `INSERT INTO inventory_movements
         (variant_id, location_id, batch_id, movement_type, quantity_delta, unit_cost, value_delta,
          reference_type, reference_id, reference_number, notes, actor_id)
       VALUES ($1, $2, $3, 'receipt', $4, $5, $6, 'stock_receipt', $7, $8, $9, $10)`,
      [
        variant.id, locationId, batchId, item.quantity, item.unitCost, lineTotal, receiptId, input.number,
        variant.is_serialized ? `${serials.length} nomor seri` : `Batch ${batchCode}`, actorId,
      ],
    )
  }
  return receiptId
}

async function seedRequestedTransfer(
  client: pg.PoolClient,
  requestedBy: string | null,
  input: {
    number: string; fromCode: string; toCode: string; notes: string
    items: Array<{ sku: string; quantity: number; serialNumber?: string }>
  },
) {
  const fromId = await lookupId(client, 'locations', 'code', input.fromCode)
  const toId = await lookupId(client, 'locations', 'code', input.toCode)
  const transferResult = await client.query<{ id: string }>(
    `INSERT INTO stock_transfers
       (transfer_number, from_location_id, to_location_id, status, notes, total_cost, requested_by, requested_at)
     VALUES ($1, $2, $3, 'requested', $4, 0, $5, now())
     RETURNING id`,
    [input.number, fromId, toId, input.notes, requestedBy],
  )
  const transferId = transferResult.rows[0]!.id

  for (let index = 0; index < input.items.length; index += 1) {
    const item = input.items[index]!
    const variant = await lookupVariant(client, item.sku)
    const itemResult = await client.query<{ id: string }>(
      `INSERT INTO stock_transfer_items (transfer_id, variant_id, quantity, sort_order)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [transferId, variant.id, item.quantity, index],
    )
    await client.query(
      `INSERT INTO inventory_stocks (variant_id, location_id, qty_on_hand, qty_reserved, min_stock, updated_at)
       VALUES ($1, $2, 0, 0, 0, now())
       ON CONFLICT (variant_id, location_id) DO NOTHING`,
      [variant.id, fromId],
    )
    await client.query(
      `UPDATE inventory_stocks SET qty_reserved = qty_reserved + $3, updated_at = now()
       WHERE variant_id = $1 AND location_id = $2`,
      [variant.id, fromId, item.quantity],
    )
    if (variant.is_serialized) {
      const serialResult = item.serialNumber
        ? await client.query<{ id: string; serial_number: string }>(
            `SELECT id, serial_number FROM inventory_serials
             WHERE serial_number = $1 AND variant_id = $2 AND location_id = $3 AND status = 'in_stock' FOR UPDATE`,
            [item.serialNumber, variant.id, fromId],
          )
        : await client.query<{ id: string; serial_number: string }>(
            `SELECT id, serial_number FROM inventory_serials
             WHERE variant_id = $1 AND location_id = $2 AND status = 'in_stock'
             ORDER BY serial_number ASC LIMIT 1 FOR UPDATE`,
            [variant.id, fromId],
          )
      const serial = serialResult.rows[0]
      if (!serial) throw new Error(`Nomor seri untuk ${item.sku} tidak tersedia`)
      await client.query(
        `UPDATE inventory_serials SET status = 'reserved', reserved_transfer_id = $2, updated_at = now() WHERE id = $1`,
        [serial.id, transferId],
      )
      await client.query(
        'INSERT INTO stock_transfer_item_serials (transfer_item_id, serial_id, serial_number) VALUES ($1, $2, $3)',
        [itemResult.rows[0]!.id, serial.id, serial.serial_number],
      )
    }
  }
  return transferId
}

async function seedInTransitTransfer(
  client: pg.PoolClient,
  actors: { requestedBy: string | null; approvedBy: string | null; shippedBy: string | null },
  input: {
    number: string; fromCode: string; toCode: string; notes: string
    items: Array<{ sku: string; quantity: number }>
  },
) {
  const fromId = await lookupId(client, 'locations', 'code', input.fromCode)
  const toId = await lookupId(client, 'locations', 'code', input.toCode)
  const transferResult = await client.query<{ id: string }>(
    `INSERT INTO stock_transfers
       (transfer_number, from_location_id, to_location_id, status, notes, total_cost,
        requested_by, requested_at, approved_by, approved_at, shipped_by, shipped_at)
     VALUES ($1, $2, $3, 'in_transit', $4, 0,
             $5, now() - interval '2 days', $6, now() - interval '1 day', $7, now() - interval '4 hours')
     RETURNING id`,
    [input.number, fromId, toId, input.notes, actors.requestedBy, actors.approvedBy, actors.shippedBy],
  )
  const transferId = transferResult.rows[0]!.id

  let totalCost = 0
  for (let index = 0; index < input.items.length; index += 1) {
    const item = input.items[index]!
    const variant = await lookupVariant(client, item.sku)
    const batchResult = await client.query<{ id: string; batch_code: string; unit_cost: string; expiry_date: string | null }>(
      `SELECT id, batch_code, unit_cost, to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date
       FROM inventory_batches
       WHERE variant_id = $1 AND location_id = $2 AND qty_remaining >= $3
       ORDER BY received_at ASC, created_at ASC LIMIT 1 FOR UPDATE`,
      [variant.id, fromId, item.quantity],
    )
    const batch = batchResult.rows[0]
    if (!batch) throw new Error(`Batch untuk ${item.sku} tidak mencukupi`)
    const unitCost = Number(batch.unit_cost)
    const value = round2(unitCost * item.quantity)
    totalCost += value

    await client.query('UPDATE inventory_batches SET qty_remaining = qty_remaining - $2 WHERE id = $1', [batch.id, item.quantity])
    await client.query(
      `UPDATE inventory_stocks SET qty_on_hand = qty_on_hand - $3, updated_at = now()
       WHERE variant_id = $1 AND location_id = $2`,
      [variant.id, fromId, item.quantity],
    )
    const itemResult = await client.query<{ id: string }>(
      `INSERT INTO stock_transfer_items (transfer_id, variant_id, quantity, sort_order)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [transferId, variant.id, item.quantity, index],
    )
    await client.query(
      `INSERT INTO stock_transfer_item_layers
         (transfer_item_id, source_batch_id, batch_code, unit_cost, quantity, expiry_date, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, 0)`,
      [itemResult.rows[0]!.id, batch.id, batch.batch_code, unitCost, item.quantity, batch.expiry_date],
    )
    await client.query(
      `INSERT INTO inventory_movements
         (variant_id, location_id, movement_type, quantity_delta, unit_cost, value_delta,
          reference_type, reference_id, reference_number, notes, actor_id, created_at)
       VALUES ($1, $2, 'transfer_out', $3, $4, $5, 'stock_transfer', $6, $7, $8, $9, now() - interval '4 hours')`,
      [variant.id, fromId, -item.quantity, unitCost, -value, transferId, input.number, `Kirim 1 batch`, actors.shippedBy],
    )
  }
  await client.query('UPDATE stock_transfers SET total_cost = $2 WHERE id = $1', [transferId, round2(totalCost)])
  return transferId
}

const useSsl = !/@(localhost|127\.0\.0\.1|\[::1\])([:/?]|$)/i.test(connectionString) && !/[?&]sslmode=disable/i.test(connectionString)
const pool = new pg.Pool({ connectionString, ssl: useSsl ? { rejectUnauthorized: false } : undefined, max: 2 })

try {
  const client = await pool.connect()
  const summary: string[] = []
  try {
    await client.query('BEGIN')

    // --- Lokasi ---
    const locationIds = new Map<string, string>()
    for (const location of locationsSeed) {
      const existing = await client.query<{ id: string }>('SELECT id FROM locations WHERE code = $1', [location.code])
      if (existing.rows[0]) {
        locationIds.set(location.code, existing.rows[0].id)
      } else {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO locations (code, name, type, address, phone, is_active)
           VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
          [location.code, location.name, location.type, location.address, location.phone],
        )
        locationIds.set(location.code, inserted.rows[0]!.id)
        summary.push(`Lokasi ${location.code} dibuat`)
      }
    }

    // --- Role map ---
    const roles = await client.query<{ id: string; code: string }>('SELECT id, code FROM roles')
    const roleIds = new Map(roles.rows.map((role) => [role.code, role.id]))
    if (!roleIds.has('super_admin')) throw new Error('Role belum tersedia. Jalankan migration terlebih dahulu.')

    // --- Pengguna demo ---
    for (const user of usersSeed) {
      const existing = await client.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [user.email])
      if (existing.rows[0]) continue
      const passwordHash = await hashPassword(user.password)
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, name, phone, is_active)
         VALUES ($1, $2, $3, $4, true) RETURNING id`,
        [user.email, passwordHash, user.name, user.phone],
      )
      const userId = inserted.rows[0]!.id
      const locationId = user.location ? locationIds.get(user.location) ?? null : null
      await client.query(
        'INSERT INTO user_roles (user_id, role_id, location_id, is_primary) VALUES ($1, $2, $3, true)',
        [userId, roleIds.get(user.role), locationId],
      )
      summary.push(`Pengguna ${user.email} dibuat`)
    }

    // --- Kategori ---
    const categoryIds = new Map<string, string>()
    for (const category of categoriesSeed) {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO product_categories (code, name, description, is_active)
         VALUES ($1, $2, $3, true)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [category.code, category.name, category.description],
      )
      categoryIds.set(category.code, inserted.rows[0]!.id)
    }

    // --- Satuan ---
    const unitIds = new Map<string, string>()
    for (const unit of unitsSeed) {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO units (code, name, symbol, is_active)
         VALUES ($1, $2, $3, true)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, symbol = EXCLUDED.symbol
         RETURNING id`,
        [unit.code, unit.name, unit.symbol],
      )
      unitIds.set(unit.code, inserted.rows[0]!.id)
    }

    // --- Produk contoh ---
    for (const product of productsSeed) {
      const existing = await client.query<{ id: string }>('SELECT id FROM products WHERE sku = $1', [product.sku])
      if (existing.rows[0]) continue
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO products (category_id, unit_id, sku, name, description, is_serialized, is_batch_tracked, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active') RETURNING id`,
        [
          categoryIds.get(product.category), unitIds.get(product.unit), product.sku, product.name,
          product.description, Boolean(product.serialized), Boolean(product.batch),
        ],
      )
      const productId = inserted.rows[0]!.id
      for (const variant of product.variants) {
        await client.query(
          `INSERT INTO product_variants (product_id, sku, name, cost_price, selling_price, is_active)
           VALUES ($1, $2, $3, $4, $5, true)`,
          [productId, variant.sku, variant.name, variant.cost, variant.price],
        )
      }
      summary.push(`Produk ${product.sku} dibuat`)
    }

    // --- Pemasok ---
    for (const supplier of suppliersSeed) {
      const existing = await client.query<{ id: string }>('SELECT id FROM suppliers WHERE code = $1', [supplier.code])
      if (existing.rows[0]) continue
      await client.query(
        `INSERT INTO suppliers (code, name, contact_person, phone, email, address, notes, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true)`,
        [supplier.code, supplier.name, supplier.contact_person, supplier.phone, supplier.email, supplier.address, supplier.notes],
      )
      summary.push(`Pemasok ${supplier.code} dibuat`)
    }

    // --- Stok demo (hanya bila belum ada dokumen penerimaan sama sekali) ---
    const receiptCount = await client.query<{ total: number }>("SELECT count(*)::int AS total FROM stock_receipts")
    if ((receiptCount.rows[0]?.total ?? 0) === 0) {
      const users = await client.query<{ email: string; id: string }>(
        `SELECT lower(email) AS email, id FROM users WHERE lower(email) IN ('admin@lokasi.local', 'gudang@lokasi.local', 'supervisor@lokasi.local')`,
      )
      const userId = (email: string) => users.rows.find((row) => row.email === email)?.id ?? null
      const adminId = userId('admin@lokasi.local')
      const gudangId = userId('gudang@lokasi.local') ?? adminId
      const supervisorId = userId('supervisor@lokasi.local') ?? adminId

      for (const receipt of demoReceipts) {
        await seedPostedReceipt(client, adminId, receipt)
      }
      summary.push(`${demoReceipts.length} penerimaan demo diposting`)

      for (const config of demoMinStocks) {
        const locationId = await lookupId(client, 'locations', 'code', config.locationCode)
        const variantId = await lookupId(client, 'product_variants', 'sku', config.sku)
        await client.query(
          `INSERT INTO inventory_stocks (variant_id, location_id, qty_on_hand, qty_reserved, min_stock, updated_at)
           VALUES ($1, $2, 0, 0, $3, now())
           ON CONFLICT (variant_id, location_id)
           DO UPDATE SET min_stock = EXCLUDED.min_stock, updated_at = now()`,
          [variantId, locationId, config.minStock],
        )
      }

      await seedRequestedTransfer(client, gudangId, {
        number: 'TRF-SEED-2601', fromCode: 'WH-01', toCode: 'CT-01',
        notes: 'Permintaan restock Counter 1 (menunggu persetujuan).',
        items: [
          { sku: 'HP-SAM-A56-8-256', quantity: 1, serialNumber: '356789012345001' },
          { sku: 'ACC-TG-9H-UNI', quantity: 5 },
          { sku: 'AUD-BAS-E3-BLK', quantity: 2 },
        ],
      })
      await seedInTransitTransfer(client, { requestedBy: gudangId, approvedBy: supervisorId, shippedBy: gudangId }, {
        number: 'TRF-SEED-2602', fromCode: 'WH-01', toCode: 'CT-02',
        notes: 'Pengiriman power bank ke Counter 2 (dalam perjalanan).',
        items: [{ sku: 'ELK-PB-10K-BLK', quantity: 2 }],
      })
      summary.push('2 transfer demo dibuat (menunggu persetujuan & dalam perjalanan)')

      await client.query(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, new_values)
         VALUES ($1, 'seed.inventory', 'system', NULL, $2)`,
        [adminId, JSON.stringify({ receipts: demoReceipts.length, min_stocks: demoMinStocks.length, transfers: 2 })],
      )
    }

    await client.query('COMMIT')
    console.info(summary.length === 0 ? 'Seed dilewati: semua data awal sudah tersedia.' : `Seed selesai:\n- ${summary.join('\n- ')}`)
    console.info('\nAkun demo (ganti kata sandi sebelum produksi):')
    for (const user of usersSeed) console.info(`  ${user.role.padEnd(16)} ${user.email} / ${user.password}`)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
} finally {
  await pool.end()
}
