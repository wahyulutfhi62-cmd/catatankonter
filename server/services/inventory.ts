import type { z } from 'zod'
import { writeAudit } from '../utils/audit'
import { getPool, withTransaction } from '../utils/db'
import { apiError } from '../utils/http'
import { assertLocationAccess, canAccessLocation, resolveScopedLocationIds, type SessionUser } from '../utils/rbac'
import type {
  inventoryListQuerySchema, minStockInputSchema, movementListQuerySchema, serialListQuerySchema,
} from '../utils/validators'

type InventoryListQuery = z.infer<typeof inventoryListQuerySchema>
type MovementListQuery = z.infer<typeof movementListQuerySchema>
type SerialListQuery = z.infer<typeof serialListQuerySchema>
type MinStockInput = z.infer<typeof minStockInputSchema>

interface AuditContext {
  userId: string
  ipAddress: string | null
  userAgent: string | null
}

const STOCK_STATUS_CONDITIONS: Record<string, string> = {
  in_stock: 'qty_on_hand > 0',
  low: 'qty_on_hand > 0 AND min_stock > 0 AND qty_on_hand <= min_stock',
  out: 'qty_on_hand = 0 AND min_stock > 0',
}

const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  receipt: 'Penerimaan',
  transfer_out: 'Transfer keluar',
  transfer_in: 'Transfer masuk',
  adjustment: 'Penyesuaian',
  opname: 'Stock opname',
  sale: 'Penjualan',
  sale_void: 'Void penjualan',
  return: 'Retur',
}

/**
 * Daftar stok per varian per lokasi.
 * Baris mencakup seluruh varian aktif pada lokasi dalam cakupan (termasuk yang stoknya 0)
 * ditambah varian nonaktif yang masih memiliki stok, sehingga stok kosong tetap terlihat.
 */
export async function listInventory(session: SessionUser, query: InventoryListQuery) {
  const pool = getPool()
  const locationIds = resolveScopedLocationIds(session, query.location_id)

  const params: unknown[] = [locationIds]
  const baseFilters: string[] = []
  if (query.category_id) {
    params.push(query.category_id)
    baseFilters.push(`rv.category_id = $${params.length}`)
  }
  if (query.q) {
    params.push(`%${query.q}%`)
    const n = params.length
    baseFilters.push(`(rv.product_name ILIKE $${n} OR rv.product_sku ILIKE $${n} OR rv.variant_name ILIKE $${n} OR rv.variant_sku ILIKE $${n})`)
  }
  const baseWhere = baseFilters.length > 0 ? baseFilters.join(' AND ') : 'true'
  const statusWhere = query.stock_status ? STOCK_STATUS_CONDITIONS[query.stock_status]! : 'true'

  const cte = `
    WITH scoped_locations AS (
      SELECT l.id, l.code, l.name, l.type
      FROM locations l
      WHERE l.id = ANY($1::uuid[]) AND l.is_active = true
    ),
    relevant_variants AS (
      SELECT v.id, v.sku AS variant_sku, v.name AS variant_name, v.is_active AS variant_active,
             p.id AS product_id, p.sku AS product_sku, p.name AS product_name, p.category_id, p.status AS product_status,
             p.is_serialized, p.is_batch_tracked, c.name AS category_name, u.symbol AS unit_symbol
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      JOIN product_categories c ON c.id = p.category_id
      JOIN units u ON u.id = p.unit_id
      WHERE (v.is_active = true AND p.status <> 'inactive')
         OR EXISTS (
           SELECT 1 FROM inventory_stocks s
           WHERE s.variant_id = v.id AND (s.qty_on_hand > 0 OR s.qty_reserved > 0)
         )
    ),
    base AS (
      SELECT rv.*, sl.id AS location_id, sl.code AS location_code, sl.name AS location_name, sl.type AS location_type,
             COALESCE(s.qty_on_hand, 0) AS qty_on_hand,
             COALESCE(s.qty_reserved, 0) AS qty_reserved,
             COALESCE(s.qty_on_hand, 0) - COALESCE(s.qty_reserved, 0) AS qty_available,
             COALESCE(s.min_stock, 0) AS min_stock,
             COALESCE(bv.stock_value, 0) AS stock_value
      FROM relevant_variants rv
      CROSS JOIN scoped_locations sl
      LEFT JOIN inventory_stocks s ON s.variant_id = rv.id AND s.location_id = sl.id
      LEFT JOIN LATERAL (
        SELECT COALESCE(sum(b.qty_remaining * b.unit_cost), 0)::numeric(16, 2) AS stock_value
        FROM inventory_batches b
        WHERE b.variant_id = rv.id AND b.location_id = sl.id AND b.qty_remaining > 0
      ) bv ON true
      WHERE ${baseWhere}
    )
  `

  const summaryResult = await pool.query<{
    total_on_hand: number; total_reserved: number; total_available: number; total_value: string
    stocked_rows: number; low_stock_count: number; out_of_stock_count: number
  }>(
    `${cte}
     SELECT COALESCE(sum(qty_on_hand), 0)::int AS total_on_hand,
            COALESCE(sum(qty_reserved), 0)::int AS total_reserved,
            COALESCE(sum(qty_available), 0)::int AS total_available,
            COALESCE(sum(stock_value), 0)::numeric(16, 2) AS total_value,
            count(*) FILTER (WHERE qty_on_hand > 0)::int AS stocked_rows,
            count(*) FILTER (WHERE qty_on_hand > 0 AND min_stock > 0 AND qty_on_hand <= min_stock)::int AS low_stock_count,
            count(*) FILTER (WHERE qty_on_hand = 0 AND min_stock > 0)::int AS out_of_stock_count
     FROM base`,
    params,
  )
  const s = summaryResult.rows[0]!

  const listParams = [...params, query.pageSize, (query.page - 1) * query.pageSize]
  const limitIdx = params.length + 1
  const offsetIdx = params.length + 2
  const [countResult, listResult] = await Promise.all([
    pool.query<{ total: number }>(`${cte} SELECT count(*)::int AS total FROM base WHERE ${statusWhere}`, params),
    pool.query(
      `${cte}
       SELECT * FROM base
       WHERE ${statusWhere}
       ORDER BY (qty_on_hand = 0) ASC, location_code ASC, product_name ASC, variant_name ASC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams,
    ),
  ])
  const total = countResult.rows[0]?.total ?? 0

  return {
    items: listResult.rows.map((row) => ({ ...row, stock_value: Number(row.stock_value) })),
    meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    summary: {
      total_on_hand: s.total_on_hand,
      total_reserved: s.total_reserved,
      total_available: s.total_available,
      total_value: Number(s.total_value),
      stocked_rows: s.stocked_rows,
      low_stock_count: s.low_stock_count,
      out_of_stock_count: s.out_of_stock_count,
    },
  }
}

/** Ringkasan stok untuk kartu dashboard, mengikuti cakupan lokasi pengguna. */
export async function getDashboardInventory(session: SessionUser) {
  const pool = getPool()
  const locationIds = session.locations.map((location) => location.id)
  const [stockResult, valueResult, transferResult] = await Promise.all([
    pool.query<{ total_on_hand: number; total_reserved: number; low_stock_count: number; out_of_stock_count: number }>(
      `SELECT COALESCE(sum(s.qty_on_hand), 0)::int AS total_on_hand,
              COALESCE(sum(s.qty_reserved), 0)::int AS total_reserved,
              count(*) FILTER (WHERE s.qty_on_hand > 0 AND s.min_stock > 0 AND s.qty_on_hand <= s.min_stock)::int AS low_stock_count,
              count(*) FILTER (WHERE s.qty_on_hand = 0 AND s.min_stock > 0)::int AS out_of_stock_count
       FROM inventory_stocks s
       WHERE s.location_id = ANY($1::uuid[])`,
      [locationIds],
    ),
    pool.query<{ total_value: string }>(
      `SELECT COALESCE(sum(b.qty_remaining * b.unit_cost), 0)::numeric(16, 2) AS total_value
       FROM inventory_batches b
       WHERE b.location_id = ANY($1::uuid[]) AND b.qty_remaining > 0`,
      [locationIds],
    ),
    pool.query<{ total: number }>(
      `SELECT count(*)::int AS total
       FROM stock_transfers
       WHERE status IN ('requested', 'approved', 'in_transit')
         AND (from_location_id = ANY($1::uuid[]) OR to_location_id = ANY($1::uuid[]))`,
      [locationIds],
    ),
  ])
  const stock = stockResult.rows[0]!
  return {
    total_on_hand: stock.total_on_hand,
    total_reserved: stock.total_reserved,
    total_value: Number(valueResult.rows[0]?.total_value ?? 0),
    low_stock_count: stock.low_stock_count,
    out_of_stock_count: stock.out_of_stock_count,
    pending_transfers: transferResult.rows[0]?.total ?? 0,
  }
}

/** Pilihan varian aktif untuk formulir penerimaan & transfer, beserta seluruh lokasi aktif. */
export async function listVariantOptions(session: SessionUser) {
  const pool = getPool()
  const [variants, locations] = await Promise.all([
    pool.query(
      `SELECT v.id, v.sku, v.name, v.cost_price, v.selling_price, v.is_active,
              p.id AS product_id, p.name AS product_name, p.sku AS product_sku,
              p.is_serialized, p.is_batch_tracked, c.name AS category_name, u.symbol AS unit_symbol
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       JOIN product_categories c ON c.id = p.category_id
       JOIN units u ON u.id = p.unit_id
       WHERE v.is_active = true AND p.status = 'active'
       ORDER BY p.name ASC, v.name ASC`,
    ),
    pool.query<{ id: string; code: string; name: string; type: string }>(
      `SELECT id, code, name, type FROM locations
       WHERE is_active = true
       ORDER BY CASE WHEN type = 'warehouse' THEN 0 ELSE 1 END, code ASC`,
    ),
  ])
  return {
    items: variants.rows.map((row) => ({
      ...row,
      cost_price: Number(row.cost_price),
      selling_price: Number(row.selling_price),
    })),
    locations: locations.rows.map((location) => ({
      ...location,
      accessible: canAccessLocation(session, location.id),
    })),
  }
}

/** Kartu stok: mutasi persediaan dengan filter lokasi/varian/jenis/tanggal/pencarian. */
export async function listMovements(session: SessionUser, query: MovementListQuery) {
  const pool = getPool()
  const locationIds = resolveScopedLocationIds(session, query.location_id)
  const conditions: string[] = ['m.location_id = ANY($1::uuid[])']
  const params: unknown[] = [locationIds]

  if (query.variant_id) {
    params.push(query.variant_id)
    conditions.push(`m.variant_id = $${params.length}`)
  }
  if (query.movement_type) {
    params.push(query.movement_type)
    conditions.push(`m.movement_type = $${params.length}`)
  }
  if (query.date_from) {
    params.push(query.date_from)
    conditions.push(`m.created_at >= $${params.length}::date`)
  }
  if (query.date_to) {
    params.push(query.date_to)
    conditions.push(`m.created_at < ($${params.length}::date + interval '1 day')`)
  }
  if (query.q) {
    params.push(`%${query.q}%`)
    const n = params.length
    conditions.push(`(COALESCE(m.reference_number, '') ILIKE $${n} OR COALESCE(m.serial_number, '') ILIKE $${n}
      OR p.name ILIKE $${n} OR p.sku ILIKE $${n} OR v.sku ILIKE $${n} OR v.name ILIKE $${n})`)
  }
  const where = `WHERE ${conditions.join(' AND ')}`
  const from = `
    FROM inventory_movements m
    JOIN product_variants v ON v.id = m.variant_id
    JOIN products p ON p.id = v.product_id
    JOIN locations l ON l.id = m.location_id
    LEFT JOIN inventory_batches b ON b.id = m.batch_id
    LEFT JOIN users u ON u.id = m.actor_id
  `

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total ${from} ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `SELECT m.id, m.variant_id, m.location_id, m.movement_type, m.quantity_delta, m.unit_cost, m.value_delta,
            m.reference_type, m.reference_id, m.reference_number, m.serial_number, m.notes, m.created_at,
            v.sku AS variant_sku, v.name AS variant_name, p.name AS product_name, p.sku AS product_sku,
            p.is_serialized, p.is_batch_tracked, l.code AS location_code, l.name AS location_name,
            b.batch_code, u.name AS actor_name
     ${from}
     ${where}
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  const items = result.rows.map((row) => ({
    ...row,
    unit_cost: Number(row.unit_cost),
    value_delta: Number(row.value_delta),
    movement_label: MOVEMENT_TYPE_LABELS[row.movement_type as string] ?? row.movement_type,
  }))
  return { items, meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) } }
}

/** Daftar nomor seri/IMEI sesuai cakupan lokasi. */
export async function listSerials(session: SessionUser, query: SerialListQuery) {
  const pool = getPool()
  const locationIds = resolveScopedLocationIds(session, query.location_id)
  // Selain nomor seri yang berada di lokasi dalam cakupan, tampilkan juga nomor seri yang sedang
  // dalam perjalanan (lokasi NULL) untuk transfer yang melibatkan lokasi dalam cakupan pengguna.
  const conditions: string[] = [
    `(s.location_id = ANY($1::uuid[]) OR (
       s.status = 'in_transit' AND s.location_id IS NULL AND EXISTS (
         SELECT 1
         FROM stock_transfer_item_serials tis
         JOIN stock_transfer_items ti ON ti.id = tis.transfer_item_id
         JOIN stock_transfers t ON t.id = ti.transfer_id
         WHERE tis.serial_id = s.id
           AND (t.from_location_id = ANY($1::uuid[]) OR t.to_location_id = ANY($1::uuid[]))
       )
     ))`,
  ]
  const params: unknown[] = [locationIds]

  if (query.status) {
    params.push(query.status)
    conditions.push(`s.status = $${params.length}`)
  }
  if (query.variant_id) {
    params.push(query.variant_id)
    conditions.push(`s.variant_id = $${params.length}`)
  }
  if (query.q) {
    params.push(`%${query.q}%`)
    const n = params.length
    conditions.push(`(s.serial_number ILIKE $${n} OR p.name ILIKE $${n} OR p.sku ILIKE $${n} OR v.sku ILIKE $${n} OR v.name ILIKE $${n})`)
  }
  const where = `WHERE ${conditions.join(' AND ')}`
  const from = `
    FROM inventory_serials s
    JOIN product_variants v ON v.id = s.variant_id
    JOIN products p ON p.id = v.product_id
    LEFT JOIN locations l ON l.id = s.location_id
    LEFT JOIN inventory_batches b ON b.id = s.batch_id
    LEFT JOIN stock_transfers t ON t.id = s.reserved_transfer_id
  `

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total ${from} ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `SELECT s.id, s.serial_number, s.status, s.variant_id, s.location_id, s.received_at, s.updated_at,
            v.sku AS variant_sku, v.name AS variant_name, p.name AS product_name, p.sku AS product_sku,
            p.is_serialized, p.is_batch_tracked, l.code AS location_code, l.name AS location_name,
            b.batch_code, to_char(b.expiry_date, 'YYYY-MM-DD') AS expiry_date,
            t.transfer_number AS reserved_transfer_number
     ${from}
     ${where}
     ORDER BY CASE s.status WHEN 'in_stock' THEN 0 WHEN 'reserved' THEN 1 WHEN 'in_transit' THEN 2 ELSE 3 END,
              s.updated_at DESC, s.serial_number ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  return { items: result.rows, meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) } }
}

/** Mengatur batas stok minimum per varian per lokasi (stok menipis bila stok fisik <= minimum). */
export async function setMinStock(session: SessionUser, input: MinStockInput, audit: AuditContext) {
  assertLocationAccess(session, input.location_id)
  return await withTransaction(async (client) => {
    const location = await client.query<{ id: string; is_active: boolean; name: string }>(
      'SELECT id, is_active, name FROM locations WHERE id = $1',
      [input.location_id],
    )
    if (!location.rows[0] || !location.rows[0].is_active) {
      throw apiError(422, 'Lokasi tidak ditemukan atau sudah nonaktif.', { fields: { location_id: 'Pilih lokasi yang aktif.' } })
    }
    const variant = await client.query<{ id: string; is_active: boolean; product_status: string }>(
      `SELECT v.id, v.is_active, p.status AS product_status
       FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1`,
      [input.variant_id],
    )
    if (!variant.rows[0] || !variant.rows[0].is_active || variant.rows[0].product_status === 'inactive') {
      throw apiError(422, 'Varian tidak ditemukan atau sudah nonaktif.', { fields: { variant_id: 'Pilih varian yang aktif.' } })
    }

    const existing = await client.query<{ min_stock: number; qty_on_hand: number; qty_reserved: number }>(
      `SELECT min_stock, qty_on_hand, qty_reserved FROM inventory_stocks
       WHERE variant_id = $1 AND location_id = $2 FOR UPDATE`,
      [input.variant_id, input.location_id],
    )
    const result = await client.query<{ variant_id: string; location_id: string; min_stock: number; qty_on_hand: number; qty_reserved: number }>(
      `INSERT INTO inventory_stocks (variant_id, location_id, qty_on_hand, qty_reserved, min_stock, updated_at)
       VALUES ($1, $2, 0, 0, $3, now())
       ON CONFLICT (variant_id, location_id)
       DO UPDATE SET min_stock = EXCLUDED.min_stock, updated_at = now()
       RETURNING variant_id, location_id, min_stock, qty_on_hand, qty_reserved`,
      [input.variant_id, input.location_id, input.min_stock],
    )
    const row = result.rows[0]!
    await writeAudit(client, {
      userId: audit.userId,
      action: 'inventory.min_stock',
      entityType: 'inventory_stock',
      entityId: input.variant_id,
      oldValues: existing.rows[0]
        ? { location_id: input.location_id, min_stock: existing.rows[0].min_stock }
        : { location_id: input.location_id, min_stock: null },
      newValues: { location_id: input.location_id, min_stock: input.min_stock },
      ipAddress: audit.ipAddress,
      userAgent: audit.userAgent,
    })
    return {
      variant_id: row.variant_id,
      location_id: row.location_id,
      min_stock: row.min_stock,
      qty_on_hand: row.qty_on_hand,
      qty_reserved: row.qty_reserved,
      location_name: location.rows[0].name,
    }
  })
}
