import type { PoolClient } from 'pg'
import type { z } from 'zod'
import { writeAudit } from '../utils/audit'
import { getPool, withTransaction } from '../utils/db'
import { apiError } from '../utils/http'
import { assertLocationAccess, resolveScopedLocationIds, type SessionUser } from '../utils/rbac'
import type {
  saleInputSchema, saleListQuerySchema, saleVoidSchema,
  shiftOpenSchema, shiftCloseSchema,
  reservationInputSchema, reservationListQuerySchema,
} from '../utils/validators'
import {
  consumeReservedStock, consumeStock, increaseStock, insertMovement, lockVariantForStock,
  lockStock, releaseReservedStock, reserveStock,
} from './stock'

type SaleInput = z.infer<typeof saleInputSchema>
type SaleVoidInput = z.infer<typeof saleVoidSchema>
type ShiftOpenInput = z.infer<typeof shiftOpenSchema>
type ShiftCloseInput = z.infer<typeof shiftCloseSchema>
type ReservationInput = z.infer<typeof reservationInputSchema>

interface AuditContext {
  userId: string
  ipAddress: string | null
  userAgent: string | null
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100
}

// ===========================================================================
// Shift kasir
// ===========================================================================

export async function listShifts(session: SessionUser, query: { page: number; pageSize: number; q?: string; location_id?: string }) {
  const pool = getPool()
  const locationIds = resolveScopedLocationIds(session, query.location_id)
  const conditions: string[] = ['s.location_id = ANY($1::uuid[])']
  const params: unknown[] = [locationIds]
  if (query.q) {
    params.push(`%${query.q}%`)
    conditions.push(`(s.id::text ILIKE $2 OR l.code ILIKE $2 OR u.name ILIKE $2)`)
  }
  const where = `WHERE ${conditions.join(' AND ')}`
  const from = `FROM cash_register_shifts s JOIN locations l ON l.id = s.location_id JOIN users u ON u.id = s.opened_by LEFT JOIN users cu ON cu.id = s.closed_by`

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total ${from} ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `SELECT s.id, s.location_id, s.opened_by, s.opened_at, s.closed_by, s.closed_at, s.status,
            s.starting_cash, s.ending_cash, s.notes, s.created_at, s.updated_at,
            l.code AS location_code, l.name AS location_name,
            u.name AS opened_by_name, cu.name AS closed_by_name
     ${from}
     ${where}
     ORDER BY s.opened_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  return {
    items: result.rows,
    meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
  }
}

export async function getActiveShift(session: SessionUser, locationId: string) {
  assertLocationAccess(session, locationId)
  const pool = getPool()
  const result = await pool.query<{ id: string; status: string }>(
    `SELECT id, status FROM cash_register_shifts
     WHERE location_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1`,
    [locationId],
  )
  return result.rows[0] ?? null
}

export async function openShift(session: SessionUser, input: ShiftOpenInput, audit: AuditContext) {
  assertLocationAccess(session, input.location_id)
  const shiftId = await withTransaction(async (client) => {
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM cash_register_shifts WHERE location_id = $1 AND status = 'open' FOR UPDATE`,
      [input.location_id],
    )
    if (existing.rows.length > 0) {
      throw apiError(409, 'Sudah ada shift yang sedang terbuka di lokasi ini.', { code: 'SHIFT_ALREADY_OPEN' })
    }

    const locationResult = await client.query<{ id: string; type: string; is_active: boolean }>(
      'SELECT id, type, is_active FROM locations WHERE id = $1 FOR UPDATE',
      [input.location_id],
    )
    const location = locationResult.rows[0]
    if (!location || !location.is_active) {
      throw apiError(422, 'Lokasi tidak ditemukan atau tidak aktif.', {
        fields: { location_id: 'Pilih lokasi yang aktif.' },
      })
    }
    if (location.type !== 'counter') {
      throw apiError(422, 'Shift kasir hanya dapat dibuka di lokasi counter.', {
        fields: { location_id: 'Pilih lokasi bertipe counter.' },
      })
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO cash_register_shifts
        (location_id, opened_by, status, starting_cash, ending_cash, notes)
       VALUES ($1, $2, 'open', $3, $3, $4)
       RETURNING id`,
      [input.location_id, audit.userId, input.starting_cash, input.notes ?? null],
    )
    await writeAudit(client, {
      userId: audit.userId, action: 'shift.open', entityType: 'cash_register_shift', entityId: inserted.rows[0]!.id,
      newValues: { location_id: input.location_id, starting_cash: input.starting_cash },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
    return inserted.rows[0]!.id
  })
  return await getShiftById(session, shiftId)
}

export async function closeShift(session: SessionUser, id: string, input: ShiftCloseInput, audit: AuditContext) {
  const shiftId = await withTransaction(async (client) => {
    const existing = await client.query<{
      id: string; location_id: string; opened_by: string; status: string; starting_cash: number
    }>('SELECT * FROM cash_register_shifts WHERE id = $1 FOR UPDATE', [id])
    const shift = existing.rows[0]
    if (!shift) throw apiError(404, 'Shift tidak ditemukan.')
    assertLocationAccess(session, shift.location_id)
    if (shift.status !== 'open') {
      throw apiError(409, 'Shift ini sudah ditutup.', { code: 'SHIFT_ALREADY_CLOSED' })
    }

    const salesResult = await client.query<{ total: number; count: number }>(
      `SELECT COALESCE(sum(total_amount), 0)::numeric AS total, count(*)::int AS count
       FROM sales WHERE shift_id = $1 AND status = 'completed'`,
      [id],
    )
    const totalSales = Number(salesResult.rows[0]!.total)
    // Kolom numeric PostgreSQL dikembalikan sebagai string oleh pg.
    const endingCash = roundMoney(Number(shift.starting_cash) + totalSales)

    await client.query(
      `UPDATE cash_register_shifts
       SET status = 'closed', closed_by = $2, closed_at = now(), ending_cash = $3, notes = $4, updated_at = now()
       WHERE id = $1`,
      [id, audit.userId, endingCash, input.notes ?? null],
    )
    await writeAudit(client, {
      userId: audit.userId, action: 'shift.close', entityType: 'cash_register_shift', entityId: id,
      oldValues: { status: 'open' }, newValues: { status: 'closed', ending_cash: endingCash },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
    return id
  })
  return await getShiftById(session, shiftId)
}

export async function getShiftById(session: SessionUser, id: string) {
  const pool = getPool()
  const result = await pool.query(
    `SELECT s.id, s.location_id, s.opened_by, s.opened_at, s.closed_by, s.closed_at, s.status,
            s.starting_cash, s.ending_cash, s.notes, s.created_at, s.updated_at,
            l.code AS location_code, l.name AS location_name,
            u.name AS opened_by_name, cu.name AS closed_by_name
     FROM cash_register_shifts s
     JOIN locations l ON l.id = s.location_id
     JOIN users u ON u.id = s.opened_by
     LEFT JOIN users cu ON cu.id = s.closed_by
     WHERE s.id = $1`,
    [id],
  )
  const row = result.rows[0]
  if (!row) throw apiError(404, 'Shift tidak ditemukan.')
  assertLocationAccess(session, row.location_id)
  return row
}

// ===========================================================================
// Penjualan
// ===========================================================================

export async function listSales(session: SessionUser, query: z.infer<typeof saleListQuerySchema>) {
  const pool = getPool()
  const locationIds = resolveScopedLocationIds(session, query.location_id)
  const conditions: string[] = ['s.location_id = ANY($1::uuid[])']
  const params: unknown[] = [locationIds]
  let paramIndex = 1
  if (query.status) {
    paramIndex += 1
    params.push(query.status)
    conditions.push(`s.status = $${paramIndex}`)
  }
  if (query.q) {
    paramIndex += 1
    params.push(`%${query.q}%`)
    conditions.push(`(s.sale_number ILIKE $${paramIndex} OR COALESCE(s.customer_name, '') ILIKE $${paramIndex} OR u.name ILIKE $${paramIndex})`)
  }
  if (query.date_from) {
    paramIndex += 1
    params.push(query.date_from)
    conditions.push(`s.created_at::date >= $${paramIndex}`)
  }
  if (query.date_to) {
    paramIndex += 1
    params.push(query.date_to)
    conditions.push(`s.created_at::date <= $${paramIndex}`)
  }
  const where = `WHERE ${conditions.join(' AND ')}`
  const from = `FROM sales s JOIN locations l ON l.id = s.location_id JOIN users u ON u.id = s.sold_by`

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total ${from} ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `SELECT s.id, s.sale_number, s.shift_id, s.location_id, s.sold_by, s.customer_name, s.customer_phone,
            s.status, s.total_amount, s.payment_method, s.created_at, s.updated_at,
            l.code AS location_code, l.name AS location_name, u.name AS sold_by_name,
            (SELECT count(*)::int FROM sale_items i WHERE i.sale_id = s.id) AS item_count,
            (SELECT COALESCE(sum(i.quantity), 0)::int FROM sale_items i WHERE i.sale_id = s.id) AS total_quantity
     ${from}
     ${where}
     ORDER BY s.created_at DESC
     LIMIT $${paramIndex + 1} OFFSET $${paramIndex + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  return {
    items: result.rows.map((row) => ({ ...row, total_amount: Number(row.total_amount) })),
    meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
  }
}

export async function getSaleById(session: SessionUser, id: string) {
  const pool = getPool()
  const header = await pool.query(
    `SELECT s.id, s.sale_number, s.shift_id, s.location_id, s.sold_by, s.customer_name, s.customer_phone,
            s.status, s.total_amount, s.payment_method, s.created_at, s.updated_at,
            s.voided_by, s.voided_at, s.void_reason, s.void_approved_by, s.void_approved_at,
            l.code AS location_code, l.name AS location_name, u.name AS sold_by_name,
            vb.name AS voided_by_name, va.name AS void_approved_by_name,
            csh.status AS shift_status
     FROM sales s
     JOIN locations l ON l.id = s.location_id
     JOIN users u ON u.id = s.sold_by
     LEFT JOIN users vb ON vb.id = s.voided_by
     LEFT JOIN users va ON va.id = s.void_approved_by
     JOIN cash_register_shifts csh ON csh.id = s.shift_id
     WHERE s.id = $1`,
    [id],
  )
  const row = header.rows[0]
  if (!row) throw apiError(404, 'Penjualan tidak ditemukan.')
  assertLocationAccess(session, row.location_id)

  const items = await pool.query(
    `SELECT i.id, i.sale_id, i.variant_id, i.quantity, i.unit_price, i.line_total, i.serial_id, i.created_at,
            s.serial_number,
            v.sku AS variant_sku, v.name AS variant_name,
            p.sku AS product_sku, p.name AS product_name, p.is_serialized
     FROM sale_items i
     JOIN product_variants v ON v.id = i.variant_id
     JOIN products p ON p.id = v.product_id
     LEFT JOIN inventory_serials s ON s.id = i.serial_id
     WHERE i.sale_id = $1 ORDER BY i.created_at ASC`,
    [id],
  )
  return { ...row, items: items.rows.map((r) => ({ ...r, unit_price: Number(r.unit_price), line_total: Number(r.line_total) })) }
}

export async function createSale(session: SessionUser, input: SaleInput, audit: AuditContext) {
  assertLocationAccess(session, input.location_id)
  await expireOverdueReservations([input.location_id])
  const saleId = await withTransaction(async (client) => {
    // Shift harus aktif dan punya akses.
    const shiftResult = await client.query<{
      id: string; location_id: string; status: string; opened_by: string
    }>('SELECT * FROM cash_register_shifts WHERE id = $1 FOR UPDATE', [input.shift_id])
    const shift = shiftResult.rows[0]
    if (!shift) throw apiError(404, 'Shift tidak ditemukan.')
    if (shift.status !== 'open') {
      throw apiError(409, 'Shift ini sudah ditutup. Buka shift baru untuk menjual.', { code: 'SHIFT_CLOSED' })
    }
    assertLocationAccess(session, shift.location_id)
    if (shift.location_id !== input.location_id) {
      throw apiError(422, 'Shift tidak cocok dengan lokasi transaksi.', {
        fields: { shift_id: 'Pilih shift yang sama dengan lokasi penjualan.' },
      })
    }

    const saleNumber = await nextDocumentNumber(client, 'SAL')
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO sales
        (sale_number, shift_id, location_id, sold_by, customer_name, customer_phone, status, total_amount, payment_method)
       VALUES ($1, $2, $3, $4, $5, $6, 'completed', 0, $7)
       RETURNING id`,
      [saleNumber, input.shift_id, input.location_id, audit.userId, input.customer_name ?? null,
       input.customer_phone ?? null, input.payment_method],
    )
    const id = inserted.rows[0]!.id

    let totalAmount = 0
    for (let index = 0; index < input.items.length; index += 1) {
      const item = input.items[index]!
      const variant = await lockVariantForStock(client, item.variant_id, `items.${index}.variant_id`)
      const label = `${variant.product_name} — ${variant.name}`
      const stock = await lockStock(client, variant.id, input.location_id)
      const available = (stock?.qty_on_hand ?? 0) - (stock?.qty_reserved ?? 0)
      if (!stock || available < item.quantity) {
        throw apiError(409, `Stok tersedia ${label} di lokasi ini hanya ${Math.max(0, available)}.`, {
          code: 'INSUFFICIENT_STOCK',
          fields: { [`items.${index}.quantity`]: `Stok tersedia: ${Math.max(0, available)}.` },
        })
      }

      if (variant.is_serialized && item.serial_ids.length !== item.quantity) {
        throw apiError(422, `${label} wajib memilih ${item.quantity} nomor seri (saat ini ${item.serial_ids.length}).`, {
          fields: { [`items.${index}.serial_ids`]: `Pilih ${item.quantity} nomor seri.` },
        })
      }
      if (!variant.is_serialized && item.serial_ids.length > 0) {
        throw apiError(422, `${label} bukan produk berserial; kosongkan pilihan nomor seri.`, {
          fields: { [`items.${index}.serial_ids`]: 'Produk ini tidak menggunakan nomor seri.' },
        })
      }

      if (variant.is_serialized) {
        const serials = await client.query<{
          id: string; serial_number: string; variant_id: string; location_id: string | null; status: string; reserved_transfer_id: string | null
        }>(
          `SELECT id, serial_number, variant_id, location_id, status, reserved_transfer_id
           FROM inventory_serials WHERE id = ANY($1::uuid[]) FOR UPDATE`,
          [item.serial_ids],
        )
        if (serials.rows.length !== item.quantity) {
          throw apiError(409, 'Sebagian nomor seri tidak ditemukan.', { code: 'SERIAL_UNAVAILABLE' })
        }
        for (const serial of serials.rows) {
          if (serial.variant_id !== item.variant_id || serial.location_id !== input.location_id
            || serial.status !== 'in_stock' || serial.reserved_transfer_id) {
            throw apiError(409, `Nomor seri ${serial.serial_number} tidak tersedia di lokasi ini.`, { code: 'SERIAL_UNAVAILABLE' })
          }
        }
        await client.query(
          `UPDATE inventory_serials
           SET status = 'sold', updated_at = now()
           WHERE id = ANY($1::uuid[]) AND status = 'in_stock' AND location_id = $2 AND reserved_transfer_id IS NULL`,
          [item.serial_ids, input.location_id],
        )
        for (const serial of serials.rows) {
          await client.query(
            'INSERT INTO sale_items (sale_id, variant_id, quantity, unit_price, line_total, serial_id) VALUES ($1, $2, $3, $4, $5, $6)',
            [id, item.variant_id, 1, Number(variant.selling_price), Number(variant.selling_price), serial.id],
          )
        }
      } else {
        const lineTotal = roundMoney(item.quantity * Number(variant.selling_price))
        await client.query(
          'INSERT INTO sale_items (sale_id, variant_id, quantity, unit_price, line_total) VALUES ($1, $2, $3, $4, $5)',
          [id, item.variant_id, item.quantity, Number(variant.selling_price), lineTotal],
        )
      }

      // Kurangi stok fisik (tidak menyentuh qty_reserved milik reservasi aktif).
      await consumeStock(client, variant.id, input.location_id, item.quantity)

      await insertMovement(client, {
        variantId: variant.id,
        locationId: input.location_id,
        movementType: 'sale',
        quantityDelta: -item.quantity,
        unitCost: Number(variant.cost_price),
        referenceType: 'sale',
        referenceId: id,
        referenceNumber: saleNumber,
        notes: `Penjualan ${saleNumber}`,
        actorId: audit.userId,
      })

      totalAmount += item.quantity * Number(variant.selling_price)
    }

    totalAmount = roundMoney(totalAmount)
    await client.query('UPDATE sales SET total_amount = $2 WHERE id = $1', [id, totalAmount])

    await writeAudit(client, {
      userId: audit.userId, action: 'sale.create', entityType: 'sale', entityId: id,
      newValues: { sale_number: saleNumber, location_id: input.location_id, total_amount: totalAmount, item_count: input.items.length },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
    return id
  })
  return await getSaleById(session, saleId)
}

export async function voidSale(session: SessionUser, id: string, input: SaleVoidInput, audit: AuditContext) {
  const saleId = await withTransaction(async (client) => {
    const saleResult = await client.query<{
      id: string; sale_number: string; location_id: string; shift_id: string; status: string; sold_by: string; total_amount: number; created_at: Date
    }>('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [id])
    const sale = saleResult.rows[0]
    if (!sale) throw apiError(404, 'Penjualan tidak ditemukan.')
    assertLocationAccess(session, sale.location_id)
    if (sale.status !== 'completed') {
      throw apiError(409, 'Hanya transaksi yang sudah selesai yang dapat dibatalkan.', { code: 'SALE_STATE' })
    }

    // Void hanya sebelum tutup shift.
    const shiftResult = await client.query<{ id: string; status: string }>(
      'SELECT id, status FROM cash_register_shifts WHERE id = $1 FOR UPDATE', [sale.shift_id],
    )
    const shift = shiftResult.rows[0]
    if (!shift || shift.status !== 'open') {
      throw apiError(409, 'Tidak dapat membatalkan transaksi pada shift yang sudah ditutup.', { code: 'SHIFT_CLOSED' })
    }

    // Approval atasan (bukan pemilik transaksi yang sama).
    if (input.approved_by === session.id) {
      throw apiError(403, 'Pembatalan transaksi harus disetujui oleh pengguna lain selain pelaku transaksi.', { code: 'SELF_VOID' })
    }
    const approverResult = await client.query<{ id: string; is_active: boolean; can_approve: boolean }>(
      `SELECT u.id, u.is_active,
              EXISTS (
                SELECT 1
                FROM user_roles ur
                JOIN role_permissions rp ON rp.role_id = ur.role_id
                JOIN permissions p ON p.id = rp.permission_id
                WHERE ur.user_id = u.id AND p.code = 'sales:void'
              ) AS can_approve
       FROM users u WHERE u.id = $1`,
      [input.approved_by],
    )
    const approver = approverResult.rows[0]
    if (!approver || !approver.is_active) {
      throw apiError(422, 'Pengguna yang menyetujui pembatalan tidak valid.', { code: 'INVALID_APPROVER' })
    }
    if (!approver.can_approve) {
      throw apiError(403, 'Pengguna yang menyetujui pembatalan harus memiliki izin persetujuan pembatalan (atasan).', { code: 'INVALID_APPROVER' })
    }

    // Kembalikan stok & serial.
    const items = await client.query<{ variant_id: string; quantity: number; is_serialized: boolean; cost_price: string }>(
      `SELECT si.variant_id, si.quantity, p.is_serialized, v.cost_price
       FROM sale_items si
       JOIN product_variants v ON v.id = si.variant_id
       JOIN products p ON p.id = v.product_id
       WHERE si.sale_id = $1`,
      [id],
    )
    for (const item of items.rows) {
      await increaseStock(client, item.variant_id, sale.location_id, item.quantity)
      if (item.is_serialized) {
        await client.query(
          `UPDATE inventory_serials
           SET status = 'in_stock', updated_at = now()
           WHERE id IN (SELECT serial_id FROM sale_items WHERE sale_id = $1 AND variant_id = $2)
             AND status = 'sold'`,
          [id, item.variant_id],
        )
      }
      await insertMovement(client, {
        variantId: item.variant_id,
        locationId: sale.location_id,
        movementType: 'sale_void',
        quantityDelta: item.quantity,
        unitCost: Number(item.cost_price),
        referenceType: 'sale',
        referenceId: sale.id,
        referenceNumber: sale.sale_number,
        notes: `Void penjualan ${sale.sale_number}`,
        actorId: audit.userId,
      })
    }

    await client.query(
      `UPDATE sales
       SET status = 'voided', voided_by = $2, voided_at = now(), void_reason = $3,
           void_approved_by = $4, void_approved_at = now(), updated_at = now()
       WHERE id = $1`,
      [id, audit.userId, input.reason, input.approved_by],
    )
    await writeAudit(client, {
      userId: audit.userId, action: 'sale.void', entityType: 'sale', entityId: id,
      oldValues: { status: 'completed' }, newValues: { status: 'voided', void_reason: input.reason, void_approved_by: input.approved_by },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
    return id
  })
  return await getSaleById(session, saleId)
}

async function nextDocumentNumber(client: PoolClient, prefix: 'SAL'): Promise<string> {
  const result = await client.query<{ day: string; seq: string }>(
    `SELECT to_char(now(), 'YYYYMMDD') AS day, nextval('pos_document_seq')::text AS seq`,
  )
  const row = result.rows[0]!
  return `${prefix}-${row.day}-${row.seq.padStart(6, '0')}`
}

// ===========================================================================
// Reservasi 24 jam (harga terkunci)
// ===========================================================================

export async function listReservations(session: SessionUser, query: z.infer<typeof reservationListQuerySchema>) {
  const pool = getPool()
  const locationIds = resolveScopedLocationIds(session, query.location_id)
  await expireOverdueReservations(locationIds)
  const conditions: string[] = ['r.location_id = ANY($1::uuid[])']
  const params: unknown[] = [locationIds]
  let paramIndex = 1
  if (query.status) {
    paramIndex += 1
    params.push(query.status)
    conditions.push(`r.status = $${paramIndex}`)
  }
  if (query.q) {
    paramIndex += 1
    params.push(`%${query.q}%`)
    conditions.push(`(r.reservation_number ILIKE $${paramIndex} OR COALESCE(r.customer_name, '') ILIKE $${paramIndex})`)
  }
  const where = `WHERE ${conditions.join(' AND ')}`
  const from = `FROM reservations r JOIN locations l ON l.id = r.location_id JOIN users u ON u.id = r.created_by`

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total ${from} ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `SELECT r.id, r.reservation_number, r.location_id, r.customer_name, r.customer_phone, r.status,
            r.expires_at, r.created_at, r.updated_at,
            l.code AS location_code, l.name AS location_name, u.name AS created_by_name,
            (SELECT count(*)::int FROM reservation_items i WHERE i.reservation_id = r.id) AS item_count,
            (SELECT COALESCE(sum(i.quantity), 0)::int FROM reservation_items i WHERE i.reservation_id = r.id) AS total_quantity,
            (SELECT COALESCE(sum(i.line_total), 0)::numeric FROM reservation_items i WHERE i.reservation_id = r.id) AS total_amount
     ${from}
     ${where}
     ORDER BY r.expires_at ASC, r.created_at DESC
     LIMIT $${paramIndex + 1} OFFSET $${paramIndex + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  return {
    items: result.rows.map((row) => ({ ...row, total_amount: Number(row.total_amount) })),
    meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
  }
}

export async function createReservation(session: SessionUser, input: ReservationInput, audit: AuditContext) {
  assertLocationAccess(session, input.location_id)
  await expireOverdueReservations([input.location_id])
  const reservationId = await withTransaction(async (client) => {
    const reservationNumber = await nextReservationNumber(client)
    const expiresAt = new Date(Date.now() + input.hours * 60 * 60 * 1000)

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO reservations
        (reservation_number, location_id, customer_name, customer_phone, status, expires_at, created_by)
       VALUES ($1, $2, $3, $4, 'active', $5, $6)
       RETURNING id`,
      [reservationNumber, input.location_id, input.customer_name, input.customer_phone ?? null, expiresAt, audit.userId],
    )
    const id = inserted.rows[0]!.id

    for (let index = 0; index < input.items.length; index += 1) {
      const item = input.items[index]!
      const variant = await lockVariantForStock(client, item.variant_id, `items.${index}.variant_id`)
      const label = `${variant.product_name} — ${variant.name}`

      if (variant.is_serialized) {
        if (!item.serial_id) {
          throw apiError(422, `${label} wajib memilih nomor seri.`, {
            fields: { [`items.${index}.serial_id`]: 'Pilih 1 nomor seri.' },
          })
        }
        if (item.quantity !== 1) {
          throw apiError(422, `${label} adalah produk berserial; pesan 1 unit per nomor seri.`, {
            fields: { [`items.${index}.quantity`]: 'Produk berserial harus 1 unit per baris.' },
          })
        }
        const serialResult = await client.query<{
          id: string; serial_number: string; variant_id: string; location_id: string | null; status: string; reserved_transfer_id: string | null
        }>(
          `SELECT id, serial_number, variant_id, location_id, status, reserved_transfer_id
           FROM inventory_serials WHERE id = $1 FOR UPDATE`,
          [item.serial_id],
        )
        const serial = serialResult.rows[0]
        if (!serial || serial.variant_id !== item.variant_id || serial.location_id !== input.location_id
          || serial.status !== 'in_stock' || serial.reserved_transfer_id) {
          throw apiError(409, `Nomor seri ${serial?.serial_number ?? ''} tidak tersedia di lokasi ini.`, { code: 'SERIAL_UNAVAILABLE' })
        }
      } else if (item.serial_id) {
        throw apiError(422, `${label} bukan produk berserial; kosongkan pilihan nomor seri.`, {
          fields: { [`items.${index}.serial_id`]: 'Produk ini tidak menggunakan nomor seri.' },
        })
      }

      const stock = await lockStock(client, variant.id, input.location_id)
      const available = (stock?.qty_on_hand ?? 0) - (stock?.qty_reserved ?? 0)
      if (!stock || available < item.quantity) {
        throw apiError(409, `Stok tersedia ${label} di lokasi ini hanya ${Math.max(0, available)}.`, {
          code: 'INSUFFICIENT_STOCK',
          fields: { [`items.${index}.quantity`]: `Stok tersedia: ${Math.max(0, available)}.` },
        })
      }
      await reserveStock(client, variant.id, input.location_id, item.quantity)

      const lineTotal = roundMoney(item.quantity * Number(variant.selling_price))
      await client.query(
        `INSERT INTO reservation_items
          (reservation_id, variant_id, quantity, unit_price_locked, line_total, serial_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, item.variant_id, item.quantity, variant.selling_price, lineTotal, item.serial_id ?? null],
      )
      if (item.serial_id) {
        const reserved = await client.query(
          `UPDATE inventory_serials
           SET status = 'reserved', reserved_transfer_id = NULL, updated_at = now()
           WHERE id = $1 AND status = 'in_stock' AND location_id = $2`,
          [item.serial_id, input.location_id],
        )
        if (reserved.rowCount !== 1) {
          throw apiError(409, `Nomor seri ${item.serial_id} tidak tersedia di lokasi ini.`, { code: 'SERIAL_UNAVAILABLE' })
        }
      }
    }

    await writeAudit(client, {
      userId: audit.userId, action: 'reservation.create', entityType: 'reservation', entityId: id,
      newValues: { reservation_number: reservationNumber, location_id: input.location_id, customer_name: input.customer_name, expires_at: expiresAt },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
    return id
  })
  return await getReservationById(session, reservationId)
}

export async function getReservationById(session: SessionUser, id: string) {
  const pool = getPool()
  const header = await pool.query(
    `SELECT r.id, r.reservation_number, r.location_id, r.customer_name, r.customer_phone, r.status,
            r.expires_at, r.created_at, r.updated_at,
            l.code AS location_code, l.name AS location_name, u.name AS created_by_name,
            (SELECT count(*)::int FROM reservation_items i WHERE i.reservation_id = r.id) AS item_count,
            (SELECT COALESCE(sum(i.quantity), 0)::int FROM reservation_items i WHERE i.reservation_id = r.id) AS total_quantity,
            (SELECT COALESCE(sum(i.line_total), 0)::numeric FROM reservation_items i WHERE i.reservation_id = r.id) AS total_amount
     FROM reservations r
     JOIN locations l ON l.id = r.location_id
     JOIN users u ON u.id = r.created_by
     WHERE r.id = $1`,
    [id],
  )
  const row = header.rows[0]
  if (!row) throw apiError(404, 'Reservasi tidak ditemukan.')
  assertLocationAccess(session, row.location_id)
  if (row.status === 'active' && new Date(row.expires_at).getTime() <= Date.now()) {
    await expireOneReservation(id)
    row.status = 'expired'
  }

  const items = await pool.query(
    `SELECT i.id, i.reservation_id, i.variant_id, i.quantity, i.unit_price_locked, i.line_total, i.serial_id, i.created_at,
            v.sku AS variant_sku, v.name AS variant_name,
            p.sku AS product_sku, p.name AS product_name, p.is_serialized,
            s.serial_number
     FROM reservation_items i
     JOIN product_variants v ON v.id = i.variant_id
     JOIN products p ON p.id = v.product_id
     LEFT JOIN inventory_serials s ON s.id = i.serial_id
     WHERE i.reservation_id = $1 ORDER BY i.created_at ASC`,
    [id],
  )
  return {
    ...row,
    total_amount: Number(row.total_amount),
    items: items.rows.map((r) => ({ ...r, unit_price_locked: Number(r.unit_price_locked), line_total: Number(r.line_total) })),
  }
}

export async function completeReservation(session: SessionUser, id: string, audit: AuditContext) {
  await expireOneReservation(id)
  const reservationId = await withTransaction(async (client) => {
    const resResult = await client.query<{
      id: string; reservation_number: string; location_id: string; status: string; expires_at: Date
    }>('SELECT * FROM reservations WHERE id = $1 FOR UPDATE', [id])
    const res = resResult.rows[0]
    if (!res) throw apiError(404, 'Reservasi tidak ditemukan.')
    assertLocationAccess(session, res.location_id)
    if (res.status === 'expired') {
      throw apiError(409, 'Reservasi sudah kedaluwarsa (24 jam).', { code: 'RESERVATION_EXPIRED' })
    }
    if (res.status !== 'active') {
      throw apiError(409, 'Hanya reservasi yang aktif yang dapat diselesaikan.', { code: 'RESERVATION_STATE' })
    }
    if (new Date(res.expires_at).getTime() <= Date.now()) {
      throw apiError(409, 'Reservasi sudah kedaluwarsa (24 jam).', { code: 'RESERVATION_EXPIRED' })
    }

    const items = await client.query<{ variant_id: string; quantity: number; serial_id: string | null; is_serialized: boolean; cost_price: string }>(
      `SELECT ri.variant_id, ri.quantity, ri.serial_id, p.is_serialized, v.cost_price
       FROM reservation_items ri
       JOIN product_variants v ON v.id = ri.variant_id
       JOIN products p ON p.id = v.product_id
       WHERE ri.reservation_id = $1`,
      [id],
    )
    for (const item of items.rows) {
      await consumeReservedStock(client, item.variant_id, res.location_id, item.quantity)
      if (item.is_serialized && item.serial_id) {
        const sold = await client.query(
          `UPDATE inventory_serials
           SET status = 'sold', updated_at = now()
           WHERE id = $1 AND status = 'reserved' AND reserved_transfer_id IS NULL AND location_id = $2`,
          [item.serial_id, res.location_id],
        )
        if (sold.rowCount !== 1) {
          throw apiError(409, 'Nomor seri reservasi tidak lagi tersedia.', { code: 'SERIAL_UNAVAILABLE' })
        }
      }
      await insertMovement(client, {
        variantId: item.variant_id,
        locationId: res.location_id,
        movementType: 'sale',
        quantityDelta: -item.quantity,
        unitCost: Number(item.cost_price),
        referenceType: 'reservation',
        referenceId: id,
        referenceNumber: res.reservation_number,
        notes: `Selesaikan reservasi ${res.reservation_number}`,
        actorId: audit.userId,
      })
    }

    await client.query("UPDATE reservations SET status = 'completed', updated_at = now() WHERE id = $1", [id])
    await writeAudit(client, {
      userId: audit.userId, action: 'reservation.complete', entityType: 'reservation', entityId: id,
      oldValues: { status: 'active' }, newValues: { status: 'completed' },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
    return id
  })
  return await getReservationById(session, reservationId)
}

export async function cancelReservation(session: SessionUser, id: string, audit: AuditContext) {
  await expireOneReservation(id)
  const reservationId = await withTransaction(async (client) => {
    const resResult = await client.query<{ id: string; location_id: string; status: string }>(
      'SELECT * FROM reservations WHERE id = $1 FOR UPDATE', [id])
    const res = resResult.rows[0]
    if (!res) throw apiError(404, 'Reservasi tidak ditemukan.')
    assertLocationAccess(session, res.location_id)
    if (res.status === 'expired') {
      throw apiError(409, 'Reservasi sudah kedaluwarsa (24 jam).', { code: 'RESERVATION_EXPIRED' })
    }
    if (res.status !== 'active') {
      throw apiError(409, 'Hanya reservasi yang aktif yang dapat dibatalkan.', { code: 'RESERVATION_STATE' })
    }

    await releaseReservationItems(client, id, res.location_id)

    await client.query("UPDATE reservations SET status = 'cancelled', updated_at = now() WHERE id = $1", [id])
    await writeAudit(client, {
      userId: audit.userId, action: 'reservation.cancel', entityType: 'reservation', entityId: id,
      oldValues: { status: 'active' }, newValues: { status: 'cancelled' },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
    return id
  })
  return await getReservationById(session, reservationId)
}

/** Melepas stok / nomor seri yang dicadangkan oleh item reservasi. */
async function releaseReservationItems(client: PoolClient, reservationId: string, locationId: string) {
  const items = await client.query<{ variant_id: string; quantity: number; serial_id: string | null }>(
    'SELECT variant_id, quantity, serial_id FROM reservation_items WHERE reservation_id = $1', [reservationId],
  )
  for (const item of items.rows) {
    await releaseReservedStock(client, item.variant_id, locationId, item.quantity)
    if (item.serial_id) {
      await client.query(
        `UPDATE inventory_serials
         SET status = 'in_stock', updated_at = now()
         WHERE id = $1 AND location_id = $2 AND status = 'reserved' AND reserved_transfer_id IS NULL`,
        [item.serial_id, locationId],
      )
    }
  }
}

/** Menandai reservasi aktif yang sudah lewat expires_at sebagai expired dan melepas cadangan stoknya. */
async function expireOneReservation(id: string) {
  await withTransaction(async (client) => {
    const result = await client.query<{ id: string; location_id: string; status: string; expires_at: Date }>(
      'SELECT id, location_id, status, expires_at FROM reservations WHERE id = $1 FOR UPDATE', [id],
    )
    const res = result.rows[0]
    if (!res || res.status !== 'active') return
    if (new Date(res.expires_at).getTime() > Date.now()) return
    await releaseReservationItems(client, res.id, res.location_id)
    await client.query("UPDATE reservations SET status = 'expired', updated_at = now() WHERE id = $1", [id])
  })
}

/** Kedaluwarsakan semua reservasi aktif yang melewati batas waktu pada lokasi dalam cakupan. */
async function expireOverdueReservations(locationIds: string[]) {
  if (locationIds.length === 0) return
  await withTransaction(async (client) => {
    const overdue = await client.query<{ id: string; location_id: string }>(
      `SELECT id, location_id FROM reservations
       WHERE status = 'active' AND expires_at <= now() AND location_id = ANY($1::uuid[])
       FOR UPDATE SKIP LOCKED`,
      [locationIds],
    )
    for (const res of overdue.rows) {
      await releaseReservationItems(client, res.id, res.location_id)
      await client.query("UPDATE reservations SET status = 'expired', updated_at = now() WHERE id = $1", [res.id])
    }
  })
}

async function nextReservationNumber(client: PoolClient): Promise<string> {
  const result = await client.query<{ day: string; seq: string }>(
    `SELECT to_char(now(), 'YYYYMMDD') AS day, nextval('pos_document_seq')::text AS seq`,
  )
  const row = result.rows[0]!
  return `RSV-${row.day}-${row.seq.padStart(6, '0')}`
}
