import type { PoolClient } from 'pg'
import { apiError } from '../utils/http'

/** Helper internal untuk operasi stok di dalam transaksi database. */

export interface ConsumedLayer {
  batch_id: string
  batch_code: string
  unit_cost: number
  quantity: number
  expiry_date: string | null
}

export interface StockVariantInfo {
  id: string
  sku: string
  name: string
  cost_price: string
  selling_price: string
  is_active: boolean
  product_id: string
  product_name: string
  product_sku: string
  product_status: string
  is_serialized: boolean
  is_batch_tracked: boolean
}

/** Nomor dokumen berurutan: RCV-YYYYMMDD-000001 / TRF-YYYYMMDD-000001. */
export async function nextDocumentNumber(client: PoolClient, prefix: 'RCV' | 'TRF'): Promise<string> {
  const result = await client.query<{ day: string; seq: string }>(
    `SELECT to_char(now(), 'YYYYMMDD') AS day, nextval('inventory_document_seq')::text AS seq`,
  )
  const row = result.rows[0]!
  return `${prefix}-${row.day}-${row.seq.padStart(6, '0')}`
}

/** Mengambil info varian + produk untuk operasi stok. Melempar 422 bila varian tidak dapat dipakai. */
export async function lockVariantForStock(client: PoolClient, variantId: string, fieldPath: string): Promise<StockVariantInfo> {
  const result = await client.query<StockVariantInfo>(
    `SELECT v.id, v.sku, v.name, v.cost_price, v.selling_price, v.is_active,
            p.id AS product_id, p.name AS product_name, p.sku AS product_sku, p.status AS product_status,
            p.is_serialized, p.is_batch_tracked
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     WHERE v.id = $1
     FOR UPDATE OF v`,
    [variantId],
  )
  const row = result.rows[0]
  if (!row) {
    throw apiError(422, 'Varian produk tidak ditemukan.', { fields: { [fieldPath]: 'Varian tidak ditemukan.' } })
  }
  if (!row.is_active || row.product_status !== 'active') {
    throw apiError(422, `${row.product_name} — ${row.name} sudah nonaktif dan tidak dapat dipakai untuk transaksi stok.`, {
      fields: { [fieldPath]: 'Varian/produk sudah nonaktif.' },
    })
  }
  return row
}

/** Mengambil info varian tanpa validasi status aktif (mis. untuk menerima transfer yang sudah berjalan). */
export async function getVariantForStock(client: PoolClient, variantId: string): Promise<StockVariantInfo | null> {
  const result = await client.query<StockVariantInfo>(
    `SELECT v.id, v.sku, v.name, v.cost_price, v.is_active,
            p.id AS product_id, p.name AS product_name, p.sku AS product_sku, p.status AS product_status,
            p.is_serialized, p.is_batch_tracked
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     WHERE v.id = $1`,
    [variantId],
  )
  return result.rows[0] ?? null
}

export async function increaseStock(client: PoolClient, variantId: string, locationId: string, quantity: number): Promise<void> {
  await client.query(
    `INSERT INTO inventory_stocks (variant_id, location_id, qty_on_hand, qty_reserved, updated_at)
     VALUES ($1, $2, $3, 0, now())
     ON CONFLICT (variant_id, location_id)
     DO UPDATE SET qty_on_hand = inventory_stocks.qty_on_hand + EXCLUDED.qty_on_hand, updated_at = now()`,
    [variantId, locationId, quantity],
  )
}

export async function lockStock(client: PoolClient, variantId: string, locationId: string) {
  const result = await client.query<{ qty_on_hand: number; qty_reserved: number; min_stock: number }>(
    `SELECT qty_on_hand, qty_reserved, min_stock
     FROM inventory_stocks
     WHERE variant_id = $1 AND location_id = $2
     FOR UPDATE`,
    [variantId, locationId],
  )
  return result.rows[0] ?? null
}

export async function reserveStock(client: PoolClient, variantId: string, locationId: string, quantity: number): Promise<void> {
  const result = await client.query(
    `UPDATE inventory_stocks
     SET qty_reserved = qty_reserved + $3, updated_at = now()
     WHERE variant_id = $1 AND location_id = $2 AND qty_on_hand - qty_reserved >= $3`,
    [variantId, locationId, quantity],
  )
  if (result.rowCount !== 1) throw stockStateError()
}

export async function releaseReservedStock(client: PoolClient, variantId: string, locationId: string, quantity: number): Promise<void> {
  const result = await client.query(
    `UPDATE inventory_stocks
     SET qty_reserved = qty_reserved - $3, updated_at = now()
     WHERE variant_id = $1 AND location_id = $2 AND qty_reserved >= $3`,
    [variantId, locationId, quantity],
  )
  if (result.rowCount !== 1) throw stockStateError()
}

/** Mengurangi stok fisik yang tidak direservasi (dipakai saat penjualan). */
export async function consumeStock(client: PoolClient, variantId: string, locationId: string, quantity: number): Promise<void> {
  const result = await client.query(
    `UPDATE inventory_stocks
     SET qty_on_hand = qty_on_hand - $3, updated_at = now()
     WHERE variant_id = $1 AND location_id = $2 AND qty_on_hand - qty_reserved >= $3`,
    [variantId, locationId, quantity],
  )
  if (result.rowCount !== 1) throw stockStateError()
}

/** Mengurangi stok fisik sekaligus reservasi (dipakai saat transfer dikirim). */
export async function consumeReservedStock(client: PoolClient, variantId: string, locationId: string, quantity: number): Promise<void> {
  const result = await client.query(
    `UPDATE inventory_stocks
     SET qty_on_hand = qty_on_hand - $3, qty_reserved = qty_reserved - $3, updated_at = now()
     WHERE variant_id = $1 AND location_id = $2 AND qty_on_hand >= $3 AND qty_reserved >= $3`,
    [variantId, locationId, quantity],
  )
  if (result.rowCount !== 1) throw stockStateError()
}

export function stockStateError() {
  return apiError(409, 'Data stok tidak konsisten dengan reservasi yang tercatat. Muat ulang halaman lalu coba lagi.', { code: 'STOCK_STATE' })
}

export interface MovementInput {
  variantId: string
  locationId: string
  batchId?: string | null
  movementType: 'receipt' | 'transfer_out' | 'transfer_in' | 'adjustment' | 'opname' | 'sale' | 'sale_void' | 'return'
  quantityDelta: number
  unitCost: number
  /** Bila diisi, dipakai sebagai nilai mutasi (mis. total nilai beberapa lapisan FIFO). */
  valueDelta?: number
  referenceType?: string | null
  referenceId?: string | null
  referenceNumber?: string | null
  serialNumber?: string | null
  notes?: string | null
  actorId?: string | null
}

/** Mencatat mutasi ke kartu stok. value_delta dihitung dari kuantitas x harga pokok atau nilai yang diberikan. */
export async function insertMovement(client: PoolClient, input: MovementInput): Promise<void> {
  const valueDelta = input.valueDelta ?? Math.round(input.quantityDelta * input.unitCost * 100) / 100
  await client.query(
    `INSERT INTO inventory_movements
       (variant_id, location_id, batch_id, movement_type, quantity_delta, unit_cost, value_delta,
        reference_type, reference_id, reference_number, serial_number, notes, actor_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      input.variantId, input.locationId, input.batchId ?? null, input.movementType, input.quantityDelta, input.unitCost, valueDelta,
      input.referenceType ?? null, input.referenceId ?? null, input.referenceNumber ?? null,
      input.serialNumber ?? null, input.notes ?? null, input.actorId ?? null,
    ],
  )
}

/**
 * Mengonsumsi stok non-serial mengikuti FIFO: batch yang paling lama diterima dipakai lebih dulu.
 * Baris batch dikunci (FOR UPDATE) agar dua transaksi tidak memakai batch yang sama.
 */
export async function consumeFifoBatches(
  client: PoolClient,
  variantId: string,
  locationId: string,
  quantity: number,
  contextLabel: string,
): Promise<ConsumedLayer[]> {
  const batches = await client.query<{ id: string; batch_code: string; unit_cost: string; qty_remaining: number; expiry_date: string | null }>(
    `SELECT id, batch_code, unit_cost, qty_remaining, to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date
     FROM inventory_batches
     WHERE variant_id = $1 AND location_id = $2 AND qty_remaining > 0
     ORDER BY received_at ASC, created_at ASC, id ASC
     FOR UPDATE`,
    [variantId, locationId],
  )

  let remaining = quantity
  const layers: ConsumedLayer[] = []
  for (const batch of batches.rows) {
    if (remaining <= 0) break
    const take = Math.min(remaining, batch.qty_remaining)
    await client.query('UPDATE inventory_batches SET qty_remaining = qty_remaining - $2 WHERE id = $1', [batch.id, take])
    layers.push({
      batch_id: batch.id,
      batch_code: batch.batch_code,
      unit_cost: Number(batch.unit_cost),
      quantity: take,
      expiry_date: batch.expiry_date,
    })
    remaining -= take
  }
  if (remaining > 0) {
    throw apiError(409, `Batch stok ${contextLabel} tidak mencukupi untuk memenuhi permintaan.`, { code: 'INSUFFICIENT_STOCK' })
  }
  return layers
}
