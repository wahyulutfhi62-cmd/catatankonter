import type { PoolClient } from 'pg'
import type { z } from 'zod'
import { writeAudit } from '../utils/audit'
import { getPool, withTransaction } from '../utils/db'
import { apiError, isUniqueViolation } from '../utils/http'
import { assertLocationAccess, resolveScopedLocationIds, type SessionUser } from '../utils/rbac'
import type { receiptInputSchema, receiptListQuerySchema } from '../utils/validators'
import { increaseStock, insertMovement, lockVariantForStock, nextDocumentNumber, type StockVariantInfo } from './stock'

type ReceiptInput = z.infer<typeof receiptInputSchema>
type ReceiptListQuery = z.infer<typeof receiptListQuerySchema>
type ReceiptItemInput = ReceiptInput['items'][number]

interface AuditContext {
  userId: string
  ipAddress: string | null
  userAgent: string | null
}

const RECEIPT_ITEM_SELECT = `
  SELECT i.id, i.receipt_id, i.variant_id, i.batch_code AS input_batch_code,
         COALESCE(b.batch_code, i.batch_code) AS batch_code,
         COALESCE(to_char(b.expiry_date, 'YYYY-MM-DD'), to_char(i.expiry_date, 'YYYY-MM-DD')) AS expiry_date,
         i.quantity, i.unit_cost, i.line_total, i.serial_numbers, i.sort_order,
         v.sku AS variant_sku, v.name AS variant_name,
         p.sku AS product_sku, p.name AS product_name, p.is_serialized, p.is_batch_tracked,
         b.id AS batch_id
  FROM stock_receipt_items i
  JOIN product_variants v ON v.id = i.variant_id
  JOIN products p ON p.id = v.product_id
  LEFT JOIN inventory_batches b ON b.receipt_item_id = i.id
`

function lineTotal(quantity: number, unitCost: number) {
  return Math.round(quantity * unitCost * 100) / 100
}

function receiptTotal(items: Array<{ quantity: number; unit_cost: number }>) {
  return Math.round(items.reduce((sum, item) => sum + lineTotal(item.quantity, item.unit_cost), 0) * 100) / 100
}

function mapReceiptItem(row: Record<string, unknown>) {
  return {
    ...row,
    quantity: Number(row.quantity),
    unit_cost: Number(row.unit_cost),
    line_total: Number(row.line_total),
    serial_numbers: (row.serial_numbers as string[] | null) ?? [],
  }
}

async function assertActiveLocation(client: PoolClient, locationId: string, field = 'location_id') {
  const result = await client.query<{ id: string; name: string; is_active: boolean }>(
    'SELECT id, name, is_active FROM locations WHERE id = $1',
    [locationId],
  )
  const location = result.rows[0]
  if (!location || !location.is_active) {
    throw apiError(422, 'Lokasi tidak ditemukan atau sudah nonaktif.', { fields: { [field]: 'Pilih lokasi yang aktif.' } })
  }
  return location
}

async function assertSupplierUsable(client: PoolClient, supplierId: string | null) {
  if (!supplierId) return
  const result = await client.query<{ id: string; is_active: boolean }>('SELECT id, is_active FROM suppliers WHERE id = $1', [supplierId])
  if (!result.rows[0] || !result.rows[0].is_active) {
    throw apiError(422, 'Pemasok tidak ditemukan atau sudah nonaktif.', { fields: { supplier_id: 'Pilih pemasok yang aktif.' } })
  }
}

/**
 * Validasi aturan per varian pada baris penerimaan:
 * - produk berserial wajib memiliki nomor seri sebanyak jumlah barang;
 * - produk non-serial tidak boleh mengirim nomor seri;
 * - produk dengan pelacakan batch wajib memiliki kode batch.
 */
async function validateReceiptItems(
  client: PoolClient,
  items: ReceiptItemInput[],
): Promise<StockVariantInfo[]> {
  const infos: StockVariantInfo[] = []
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!
    const variant = await lockVariantForStock(client, item.variant_id, `items.${index}.variant_id`)
    const label = `${variant.product_name} — ${variant.name}`
    if (variant.is_serialized) {
      if (item.serial_numbers.length !== item.quantity) {
        throw apiError(422, `${label} wajib memiliki ${item.quantity} nomor seri (saat ini ${item.serial_numbers.length}).`, {
          fields: { [`items.${index}.serial_numbers`]: `Jumlah nomor seri harus sama dengan jumlah barang (${item.quantity}).` },
        })
      }
    } else if (item.serial_numbers.length > 0) {
      throw apiError(422, `${label} bukan produk berserial; kosongkan nomor seri.`, {
        fields: { [`items.${index}.serial_numbers`]: 'Produk ini tidak menggunakan nomor seri.' },
      })
    }
    if (variant.is_batch_tracked && !item.batch_code) {
      throw apiError(422, `${label} wajib mencantumkan kode batch.`, {
        fields: { [`items.${index}.batch_code`]: 'Kode batch wajib diisi untuk produk dengan pelacakan batch.' },
      })
    }
    infos.push(variant)
  }
  return infos
}

function rethrowReceiptError(error: unknown): never {
  if (isUniqueViolation(error, 'inventory_serials_number_idx')) {
    throw apiError(409, 'Salah satu nomor seri sudah terdaftar di persediaan. Periksa kembali nomor seri yang dimasukkan.', { code: 'SERIAL_DUPLICATE' })
  }
  throw error
}

function buildReceiptDetail(row: Record<string, unknown>, items: Record<string, unknown>[]) {
  const mappedItems = items.map(mapReceiptItem)
  return {
    ...row,
    total_cost: Number(row.total_cost),
    item_count: mappedItems.length,
    total_quantity: mappedItems.reduce((sum, item) => sum + item.quantity, 0),
    items: mappedItems,
  }
}

// ===========================================================================
// Daftar & detail
// ===========================================================================
export async function listReceipts(session: SessionUser, query: ReceiptListQuery) {
  const pool = getPool()
  const locationIds = resolveScopedLocationIds(session, query.location_id)
  const conditions: string[] = ['r.location_id = ANY($1::uuid[])']
  const params: unknown[] = [locationIds]

  if (query.status) {
    params.push(query.status)
    conditions.push(`r.status = $${params.length}`)
  }
  if (query.supplier_id) {
    params.push(query.supplier_id)
    conditions.push(`r.supplier_id = $${params.length}`)
  }
  if (query.q) {
    params.push(`%${query.q}%`)
    const n = params.length
    conditions.push(`(r.receipt_number ILIKE $${n} OR COALESCE(r.notes, '') ILIKE $${n} OR COALESCE(s.name, '') ILIKE $${n} OR l.name ILIKE $${n})`)
  }
  const where = `WHERE ${conditions.join(' AND ')}`
  const from = `
    FROM stock_receipts r
    JOIN locations l ON l.id = r.location_id
    LEFT JOIN suppliers s ON s.id = r.supplier_id
  `

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total ${from} ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `SELECT r.id, r.receipt_number, r.location_id, r.supplier_id, to_char(r.receipt_date, 'YYYY-MM-DD') AS receipt_date,
            r.status, r.notes, r.total_cost, r.created_by, r.posted_by, r.posted_at, r.created_at, r.updated_at,
            l.code AS location_code, l.name AS location_name,
            s.code AS supplier_code, s.name AS supplier_name,
            cu.name AS created_by_name, pu.name AS posted_by_name,
            (SELECT count(*)::int FROM stock_receipt_items i WHERE i.receipt_id = r.id) AS item_count,
            (SELECT COALESCE(sum(i.quantity), 0)::int FROM stock_receipt_items i WHERE i.receipt_id = r.id) AS total_quantity
     ${from}
     LEFT JOIN users cu ON cu.id = r.created_by
     LEFT JOIN users pu ON pu.id = r.posted_by
     ${where}
     ORDER BY CASE r.status WHEN 'draft' THEN 0 ELSE 1 END, r.receipt_date DESC, r.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  return {
    items: result.rows.map((row) => ({ ...row, total_cost: Number(row.total_cost) })),
    meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
  }
}

export async function getReceiptById(session: SessionUser, id: string) {
  const pool = getPool()
  const result = await pool.query(
    `SELECT r.id, r.receipt_number, r.location_id, r.supplier_id, to_char(r.receipt_date, 'YYYY-MM-DD') AS receipt_date,
            r.status, r.notes, r.total_cost, r.created_by, r.posted_by, r.posted_at, r.created_at, r.updated_at,
            l.code AS location_code, l.name AS location_name,
            s.code AS supplier_code, s.name AS supplier_name,
            cu.name AS created_by_name, pu.name AS posted_by_name
     FROM stock_receipts r
     JOIN locations l ON l.id = r.location_id
     LEFT JOIN suppliers s ON s.id = r.supplier_id
     LEFT JOIN users cu ON cu.id = r.created_by
     LEFT JOIN users pu ON pu.id = r.posted_by
     WHERE r.id = $1`,
    [id],
  )
  const row = result.rows[0]
  if (!row) throw apiError(404, 'Penerimaan barang tidak ditemukan.')
  assertLocationAccess(session, row.location_id)

  const itemsResult = await pool.query(`${RECEIPT_ITEM_SELECT} WHERE i.receipt_id = $1 ORDER BY i.sort_order ASC, i.created_at ASC`, [id])
  return buildReceiptDetail(row, itemsResult.rows)
}

// ===========================================================================
// Buat / ubah / hapus draf
// ===========================================================================
async function insertReceiptItems(client: PoolClient, receiptId: string, items: ReceiptItemInput[]) {
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!
    await client.query(
      `INSERT INTO stock_receipt_items
         (receipt_id, variant_id, batch_code, expiry_date, quantity, unit_cost, line_total, serial_numbers, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9)`,
      [
        receiptId, item.variant_id, item.batch_code, item.expiry_date, item.quantity, item.unit_cost,
        lineTotal(item.quantity, item.unit_cost), item.serial_numbers, index,
      ],
    )
  }
}

export async function createReceipt(session: SessionUser, input: ReceiptInput, audit: AuditContext) {
  assertLocationAccess(session, input.location_id)
  const receiptId = await withTransaction(async (client) => {
    await assertActiveLocation(client, input.location_id)
    await assertSupplierUsable(client, input.supplier_id)
    await validateReceiptItems(client, input.items)

    const receiptNumber = await nextDocumentNumber(client, 'RCV')
    const total = receiptTotal(input.items)
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO stock_receipts (receipt_number, location_id, supplier_id, receipt_date, status, notes, total_cost, created_by)
       VALUES ($1, $2, $3, $4, 'draft', $5, $6, $7)
       RETURNING id`,
      [receiptNumber, input.location_id, input.supplier_id, input.receipt_date, input.notes, total, audit.userId],
    )
    const id = inserted.rows[0]!.id
    await insertReceiptItems(client, id, input.items)
    await writeAudit(client, {
      userId: audit.userId, action: 'receipt.create', entityType: 'stock_receipt', entityId: id,
      newValues: { receipt_number: receiptNumber, ...input, total_cost: total },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
    return id
  })
  return await getReceiptById(session, receiptId)
}

export async function updateReceipt(session: SessionUser, id: string, input: ReceiptInput, audit: AuditContext) {
  await withTransaction(async (client) => {
    const existingResult = await client.query('SELECT * FROM stock_receipts WHERE id = $1 FOR UPDATE', [id])
    const existing = existingResult.rows[0]
    if (!existing) throw apiError(404, 'Penerimaan barang tidak ditemukan.')
    assertLocationAccess(session, existing.location_id)
    assertLocationAccess(session, input.location_id)
    if (existing.status !== 'draft') {
      throw apiError(409, 'Penerimaan yang sudah diposting tidak dapat diubah.', { code: 'RECEIPT_POSTED' })
    }
    await assertActiveLocation(client, input.location_id)
    await assertSupplierUsable(client, input.supplier_id)
    // Kunci varian hanya setelah memastikan draf masih berstatus draft.
    const oldItems = await client.query<{ variant_id: string; quantity: number; unit_cost: string }>(
      'SELECT variant_id, quantity, unit_cost FROM stock_receipt_items WHERE receipt_id = $1 FOR UPDATE',
      [id],
    )
    await validateReceiptItems(client, input.items)

    const total = receiptTotal(input.items)
    await client.query(
      `UPDATE stock_receipts
       SET location_id = $2, supplier_id = $3, receipt_date = $4, notes = $5, total_cost = $6, updated_at = now()
       WHERE id = $1`,
      [id, input.location_id, input.supplier_id, input.receipt_date, input.notes, total],
    )
    await client.query('DELETE FROM stock_receipt_items WHERE receipt_id = $1', [id])
    await insertReceiptItems(client, id, input.items)
    await writeAudit(client, {
      userId: audit.userId, action: 'receipt.update', entityType: 'stock_receipt', entityId: id,
      oldValues: { ...existing, items: oldItems.rows }, newValues: { ...input, total_cost: total },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
  })
  return await getReceiptById(session, id)
}

export async function deleteReceipt(session: SessionUser, id: string, audit: AuditContext) {
  await withTransaction(async (client) => {
    const existingResult = await client.query('SELECT * FROM stock_receipts WHERE id = $1 FOR UPDATE', [id])
    const existing = existingResult.rows[0]
    if (!existing) throw apiError(404, 'Penerimaan barang tidak ditemukan.')
    assertLocationAccess(session, existing.location_id)
    if (existing.status !== 'draft') {
      throw apiError(409, 'Penerimaan yang sudah diposting tidak dapat dihapus karena sudah menambah stok.', { code: 'RECEIPT_POSTED' })
    }
    await client.query('DELETE FROM stock_receipts WHERE id = $1', [id])
    await writeAudit(client, {
      userId: audit.userId, action: 'receipt.delete', entityType: 'stock_receipt', entityId: id,
      oldValues: existing, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
  })
  return { success: true, id }
}

// ===========================================================================
// Posting: menambah stok, batch FIFO, nomor seri, dan kartu stok
// ===========================================================================
export async function postReceipt(session: SessionUser, id: string, audit: AuditContext) {
  try {
    await withTransaction(async (client) => {
      const existingResult = await client.query('SELECT * FROM stock_receipts WHERE id = $1 FOR UPDATE', [id])
      const existing = existingResult.rows[0]
      if (!existing) throw apiError(404, 'Penerimaan barang tidak ditemukan.')
      assertLocationAccess(session, existing.location_id)
      if (existing.status !== 'draft') {
        throw apiError(409, 'Penerimaan ini sudah diposting sebelumnya.', { code: 'RECEIPT_POSTED' })
      }

      const itemsResult = await client.query<{
        id: string; variant_id: string; batch_code: string | null; expiry_date: string | null;
        quantity: number; unit_cost: string; line_total: string; serial_numbers: string[]; sort_order: number
      }>(
        `SELECT id, variant_id, batch_code, to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date,
                quantity, unit_cost, line_total, serial_numbers, sort_order
         FROM stock_receipt_items WHERE receipt_id = $1 ORDER BY sort_order ASC, created_at ASC FOR UPDATE`,
        [id],
      )
      const items = itemsResult.rows
      if (items.length === 0) {
        throw apiError(422, 'Penerimaan tidak memiliki item untuk diposting.')
      }

      // Validasi ulang terhadap kondisi katalog & stok terkini.
      const itemInputs: ReceiptItemInput[] = items.map((item) => ({
        variant_id: item.variant_id,
        batch_code: item.batch_code,
        expiry_date: item.expiry_date,
        quantity: item.quantity,
        unit_cost: Number(item.unit_cost),
        serial_numbers: item.serial_numbers ?? [],
      }))
      const variants = await validateReceiptItems(client, itemInputs)

      const allSerials = items.flatMap((item) => item.serial_numbers ?? [])
      if (allSerials.length > 0) {
        const conflicts = await client.query<{ serial_number: string }>(
          'SELECT serial_number FROM inventory_serials WHERE serial_number = ANY($1::text[]) ORDER BY serial_number LIMIT 10',
          [allSerials],
        )
        if (conflicts.rows.length > 0) {
          const codes = conflicts.rows.map((row) => row.serial_number).join(', ')
          throw apiError(409, `Nomor seri sudah terdaftar di persediaan: ${codes}${conflicts.rows.length === 10 ? ', …' : ''}`, {
            code: 'SERIAL_DUPLICATE',
            fields: { items: 'Terdapat nomor seri yang sudah terdaftar. Ubah draf untuk memperbaiki.' },
          })
        }
      }

      for (let index = 0; index < items.length; index += 1) {
        const item = items[index]!
        const variant = variants[index]!
        const quantity = Number(item.quantity)
        const unitCost = Number(item.unit_cost)
        const lineValue = Number(item.line_total)
        const effectiveBatchCode = item.batch_code || `${existing.receipt_number}-${String(index + 1).padStart(2, '0')}`

        const batchResult = await client.query<{ id: string }>(
          `INSERT INTO inventory_batches
             (variant_id, location_id, batch_code, supplier_id, receipt_item_id, unit_cost, qty_in, qty_remaining,
              expiry_date, received_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, ($9::date + time '08:00') AT TIME ZONE 'Asia/Jakarta')
           RETURNING id`,
          [
            item.variant_id, existing.location_id, effectiveBatchCode, existing.supplier_id, item.id,
            unitCost, quantity, item.expiry_date, existing.receipt_date,
          ],
        )
        const batchId = batchResult.rows[0]!.id

        await increaseStock(client, item.variant_id, existing.location_id, quantity)

        for (const serialNumber of item.serial_numbers ?? []) {
          await client.query(
            `INSERT INTO inventory_serials (variant_id, serial_number, batch_id, location_id, status, received_at)
             VALUES ($1, $2, $3, $4, 'in_stock', now())`,
            [item.variant_id, serialNumber, batchId, existing.location_id],
          )
        }

        await insertMovement(client, {
          variantId: item.variant_id,
          locationId: existing.location_id,
          batchId,
          movementType: 'receipt',
          quantityDelta: quantity,
          unitCost,
          valueDelta: lineValue,
          referenceType: 'stock_receipt',
          referenceId: id,
          referenceNumber: existing.receipt_number,
          serialNumber: item.serial_numbers.length === 1 ? item.serial_numbers[0]! : null,
          notes: variant.is_serialized ? `${item.serial_numbers.length} nomor seri` : (item.batch_code ? `Batch ${effectiveBatchCode}` : null),
          actorId: audit.userId,
        })
      }

      const total = receiptTotal(itemInputs)
      await client.query(
        `UPDATE stock_receipts
         SET status = 'posted', posted_by = $2, posted_at = now(), total_cost = $3, updated_at = now()
         WHERE id = $1`,
        [id, audit.userId, total],
      )
      await writeAudit(client, {
        userId: audit.userId, action: 'receipt.post', entityType: 'stock_receipt', entityId: id,
        oldValues: { status: 'draft' }, newValues: { status: 'posted', total_cost: total, item_count: items.length },
        ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
    })
  } catch (error) {
    rethrowReceiptError(error)
  }
  return await getReceiptById(session, id)
}
