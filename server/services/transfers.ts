import type { PoolClient } from 'pg'
import type { z } from 'zod'
import { writeAudit } from '../utils/audit'
import { getPool, withTransaction } from '../utils/db'
import { apiError } from '../utils/http'
import { assertLocationAccess, canAccessLocation, resolveScopedLocationIds, type SessionUser } from '../utils/rbac'
import type { transferInputSchema, transferListQuerySchema } from '../utils/validators'
import {
  consumeFifoBatches, consumeReservedStock, increaseStock, insertMovement, lockStock, lockVariantForStock,
  nextDocumentNumber, releaseReservedStock, reserveStock, stockStateError, type ConsumedLayer,
} from './stock'

type TransferInput = z.infer<typeof transferInputSchema>
type TransferListQuery = z.infer<typeof transferListQuerySchema>

interface AuditContext {
  userId: string
  ipAddress: string | null
  userAgent: string | null
}

interface TransferHeader {
  id: string
  transfer_number: string
  from_location_id: string
  to_location_id: string
  status: string
  requested_by: string | null
  requested_at: string
  notes: string | null
  rejection_reason: string | null
  total_cost: string
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100
}

// ===========================================================================
// Query bersama
// ===========================================================================
const TRANSFER_HEADER_SELECT = `
  SELECT t.id, t.transfer_number, t.from_location_id, t.to_location_id, t.status, t.notes, t.rejection_reason,
         t.total_cost, t.requested_by, t.requested_at, t.approved_by, t.approved_at,
         t.rejected_by, t.rejected_at, t.shipped_by, t.shipped_at, t.received_by, t.received_at,
         t.created_at, t.updated_at,
         fl.code AS from_code, fl.name AS from_name, fl.type AS from_type,
         tl.code AS to_code, tl.name AS to_name, tl.type AS to_type,
         ru.name AS requested_by_name, au.name AS approved_by_name, rju.name AS rejected_by_name,
         su.name AS shipped_by_name, rcu.name AS received_by_name
  FROM stock_transfers t
  JOIN locations fl ON fl.id = t.from_location_id
  JOIN locations tl ON tl.id = t.to_location_id
  LEFT JOIN users ru ON ru.id = t.requested_by
  LEFT JOIN users au ON au.id = t.approved_by
  LEFT JOIN users rju ON rju.id = t.rejected_by
  LEFT JOIN users su ON su.id = t.shipped_by
  LEFT JOIN users rcu ON rcu.id = t.received_by
`

function buildTransferDetail(header: Record<string, unknown>, items: Record<string, unknown>[]) {
  return { ...header, total_cost: Number(header.total_cost), items }
}

// ===========================================================================
// Daftar & detail
// ===========================================================================
export async function listTransfers(session: SessionUser, query: TransferListQuery) {
  const pool = getPool()
  const locationIds = resolveScopedLocationIds(session, query.location_id)
  const conditions: string[] = ['(t.from_location_id = ANY($1::uuid[]) OR t.to_location_id = ANY($1::uuid[]))']
  const params: unknown[] = [locationIds]

  if (query.status) {
    params.push(query.status)
    conditions.push(`t.status = $${params.length}`)
  }
  if (query.q) {
    params.push(`%${query.q}%`)
    const n = params.length
    conditions.push(`(t.transfer_number ILIKE $${n} OR COALESCE(t.notes, '') ILIKE $${n} OR fl.name ILIKE $${n} OR tl.name ILIKE $${n})`)
  }
  const where = `WHERE ${conditions.join(' AND ')}`

  const countResult = await pool.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM stock_transfers t
     JOIN locations fl ON fl.id = t.from_location_id
     JOIN locations tl ON tl.id = t.to_location_id
     ${where}`,
    params,
  )
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `${TRANSFER_HEADER_SELECT}
     ${where}
     ORDER BY
       CASE t.status WHEN 'requested' THEN 0 WHEN 'approved' THEN 1 WHEN 'in_transit' THEN 2 ELSE 3 END,
       t.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  const rows = await Promise.all(result.rows.map(async (row) => {
    const stats = await pool.query<{ item_count: number; total_quantity: number }>(
      `SELECT count(*)::int AS item_count, COALESCE(sum(quantity), 0)::int AS total_quantity
       FROM stock_transfer_items WHERE transfer_id = $1`,
      [row.id],
    )
    return {
      ...row,
      total_cost: Number(row.total_cost),
      item_count: stats.rows[0]?.item_count ?? 0,
      total_quantity: stats.rows[0]?.total_quantity ?? 0,
    }
  }))
  return { items: rows, meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) } }
}

export async function getTransferById(session: SessionUser, id: string) {
  const pool = getPool()
  const headerResult = await pool.query(`${TRANSFER_HEADER_SELECT} WHERE t.id = $1`, [id])
  const header = headerResult.rows[0]
  if (!header) throw apiError(404, 'Transfer stok tidak ditemukan.')
  if (!canAccessLocation(session, header.from_location_id) && !canAccessLocation(session, header.to_location_id)) {
    throw apiError(403, 'Anda tidak memiliki akses ke transfer ini.', { code: 'LOCATION_FORBIDDEN' })
  }

  const itemsResult = await pool.query<{ id: string }>(
    `SELECT ti.id, ti.variant_id, ti.quantity, ti.sort_order,
            v.sku AS variant_sku, v.name AS variant_name,
            p.sku AS product_sku, p.name AS product_name, p.is_serialized, p.is_batch_tracked
     FROM stock_transfer_items ti
     JOIN product_variants v ON v.id = ti.variant_id
     JOIN products p ON p.id = v.product_id
     WHERE ti.transfer_id = $1
     ORDER BY ti.sort_order ASC, ti.created_at ASC`,
    [id],
  )
  const itemIds = itemsResult.rows.map((item) => item.id)
  const [serialsResult, layersResult] = itemIds.length > 0
    ? await Promise.all([
        pool.query(
          `SELECT tis.transfer_item_id, tis.serial_id, tis.serial_number
           FROM stock_transfer_item_serials tis
           WHERE tis.transfer_item_id = ANY($1::uuid[])
           ORDER BY tis.serial_number ASC`,
          [itemIds],
        ),
        pool.query(
          `SELECT l.id, l.transfer_item_id, l.source_batch_id, l.destination_batch_id, l.batch_code,
                  l.unit_cost, l.quantity, to_char(l.expiry_date, 'YYYY-MM-DD') AS expiry_date, l.sort_order
           FROM stock_transfer_item_layers l
           WHERE l.transfer_item_id = ANY($1::uuid[])
           ORDER BY l.sort_order ASC, l.created_at ASC`,
          [itemIds],
        ),
      ])
    : [{ rows: [] as Record<string, unknown>[] }, { rows: [] as Record<string, unknown>[] }]

  const items = itemsResult.rows.map((item) => ({
    ...item,
    serials: serialsResult.rows
      .filter((serial) => serial.transfer_item_id === item.id)
      .map((serial) => ({ serial_id: serial.serial_id as string, serial_number: serial.serial_number as string })),
    layers: layersResult.rows
      .filter((layer) => layer.transfer_item_id === item.id)
      .map((layer) => ({
        id: layer.id as string,
        source_batch_id: layer.source_batch_id as string | null,
        destination_batch_id: layer.destination_batch_id as string | null,
        batch_code: layer.batch_code as string,
        unit_cost: Number(layer.unit_cost),
        quantity: Number(layer.quantity),
        expiry_date: layer.expiry_date as string | null,
      })),
  }))
  return buildTransferDetail(header, items)
}

// ===========================================================================
// Helper internal
// ===========================================================================
async function lockTransfer(client: PoolClient, id: string): Promise<TransferHeader> {
  const result = await client.query<TransferHeader>('SELECT * FROM stock_transfers WHERE id = $1 FOR UPDATE', [id])
  const transfer = result.rows[0]
  if (!transfer) throw apiError(404, 'Transfer stok tidak ditemukan.')
  return transfer
}

async function assertActiveLocations(client: PoolClient, fromId: string, toId: string) {
  const result = await client.query<{ id: string; name: string; is_active: boolean }>(
    'SELECT id, name, is_active FROM locations WHERE id = ANY($1::uuid[])',
    [[fromId, toId]],
  )
  for (const [field, locationId] of [['from_location_id', fromId], ['to_location_id', toId]] as const) {
    const location = result.rows.find((row) => row.id === locationId)
    if (!location || !location.is_active) {
      throw apiError(422, 'Lokasi tidak ditemukan atau sudah nonaktif.', { fields: { [field]: 'Pilih lokasi yang aktif.' } })
    }
  }
}

/** Melepas seluruh reservasi stok & nomor seri milik transfer (dipakai saat tolak/batal). */
async function releaseTransferReservations(client: PoolClient, transfer: TransferHeader) {
  const items = await client.query<{ variant_id: string; quantity: number }>(
    'SELECT variant_id, quantity FROM stock_transfer_items WHERE transfer_id = $1',
    [transfer.id],
  )
  for (const item of items.rows) {
    await releaseReservedStock(client, item.variant_id, transfer.from_location_id, item.quantity)
  }
  await client.query(
    `UPDATE inventory_serials
     SET status = 'in_stock', reserved_transfer_id = NULL, updated_at = now()
     WHERE reserved_transfer_id = $1 AND status = 'reserved'`,
    [transfer.id],
  )
}

function mergeLayers(layers: ConsumedLayer[]): ConsumedLayer[] {
  const merged: ConsumedLayer[] = []
  for (const layer of layers) {
    const existing = merged.find((item) => item.batch_id === layer.batch_id)
    if (existing) existing.quantity += layer.quantity
    else merged.push({ ...layer })
  }
  return merged
}

// ===========================================================================
// Pengajuan transfer (reservasi stok)
// ===========================================================================
export async function createTransfer(session: SessionUser, input: TransferInput, audit: AuditContext) {
  const transferId = await withTransaction(async (client) => {
    if (!canAccessLocation(session, input.from_location_id) && !canAccessLocation(session, input.to_location_id)) {
      throw apiError(403, 'Anda hanya dapat mengajukan transfer dari atau ke lokasi dalam cakupan Anda.', { code: 'LOCATION_FORBIDDEN' })
    }
    await assertActiveLocations(client, input.from_location_id, input.to_location_id)

    const transferNumber = await nextDocumentNumber(client, 'TRF')
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO stock_transfers (transfer_number, from_location_id, to_location_id, status, notes, total_cost, requested_by)
       VALUES ($1, $2, $3, 'requested', $4, 0, $5)
       RETURNING id`,
      [transferNumber, input.from_location_id, input.to_location_id, input.notes, audit.userId],
    )
    const id = inserted.rows[0]!.id

    for (let index = 0; index < input.items.length; index += 1) {
      const item = input.items[index]!
      const variant = await lockVariantForStock(client, item.variant_id, `items.${index}.variant_id`)
      const label = `${variant.product_name} — ${variant.name}`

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

      const stock = await lockStock(client, variant.id, input.from_location_id)
      const available = (stock?.qty_on_hand ?? 0) - (stock?.qty_reserved ?? 0)
      if (!stock || available < item.quantity) {
        throw apiError(409, `Stok tersedia ${label} di lokasi asal hanya ${Math.max(0, available)}.`, {
          code: 'INSUFFICIENT_STOCK',
          fields: { [`items.${index}.quantity`]: `Stok tersedia: ${Math.max(0, available)}.` },
        })
      }
      await reserveStock(client, variant.id, input.from_location_id, item.quantity)

      const itemInserted = await client.query<{ id: string }>(
        `INSERT INTO stock_transfer_items (transfer_id, variant_id, quantity, sort_order)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [id, item.variant_id, item.quantity, index],
      )
      const transferItemId = itemInserted.rows[0]!.id

      if (variant.is_serialized) {
        const serials = await client.query<{
          id: string; serial_number: string; variant_id: string; location_id: string | null; status: string; reserved_transfer_id: string | null
        }>(
          `SELECT id, serial_number, variant_id, location_id, status, reserved_transfer_id
           FROM inventory_serials WHERE id = ANY($1::uuid[]) FOR UPDATE`,
          [item.serial_ids],
        )
        if (serials.rows.length !== item.quantity) {
          throw apiError(409, 'Sebagian nomor seri yang dipilih tidak ditemukan. Muat ulang data lalu coba lagi.', {
            code: 'SERIAL_UNAVAILABLE', fields: { [`items.${index}.serial_ids`]: 'Nomor seri tidak ditemukan.' },
          })
        }
        for (const serial of serials.rows) {
          if (serial.variant_id !== item.variant_id || serial.location_id !== input.from_location_id
            || serial.status !== 'in_stock' || serial.reserved_transfer_id) {
            throw apiError(409, `Nomor seri ${serial.serial_number} sudah tidak tersedia di lokasi asal.`, {
              code: 'SERIAL_UNAVAILABLE',
              fields: { [`items.${index}.serial_ids`]: `${serial.serial_number} tidak tersedia di lokasi asal.` },
            })
          }
        }
        const updated = await client.query(
          `UPDATE inventory_serials
           SET status = 'reserved', reserved_transfer_id = $2, updated_at = now()
           WHERE id = ANY($1::uuid[]) AND status = 'in_stock' AND location_id = $3 AND reserved_transfer_id IS NULL`,
          [item.serial_ids, id, input.from_location_id],
        )
        if (updated.rowCount !== item.quantity) throw stockStateError()

        for (const serial of serials.rows) {
          await client.query(
            'INSERT INTO stock_transfer_item_serials (transfer_item_id, serial_id, serial_number) VALUES ($1, $2, $3)',
            [transferItemId, serial.id, serial.serial_number],
          )
        }
      }
    }

    await writeAudit(client, {
      userId: audit.userId, action: 'transfer.request', entityType: 'stock_transfer', entityId: id,
      newValues: { transfer_number: transferNumber, ...input },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
    return id
  })
  return await getTransferById(session, transferId)
}

// ===========================================================================
// Persetujuan / penolakan
// ===========================================================================
export async function approveTransfer(session: SessionUser, id: string, audit: AuditContext) {
  await withTransaction(async (client) => {
    const transfer = await lockTransfer(client, id)
    assertLocationAccess(session, transfer.from_location_id)
    if (transfer.status !== 'requested') {
      throw apiError(409, 'Transfer ini tidak sedang menunggu persetujuan.', { code: 'TRANSFER_STATE' })
    }
    if (transfer.requested_by === session.id) {
      throw apiError(403, 'Persetujuan transfer harus dilakukan oleh pengguna lain selain pemohon.', { code: 'SELF_APPROVAL' })
    }
    await client.query(
      `UPDATE stock_transfers
       SET status = 'approved', approved_by = $2, approved_at = now(), updated_at = now()
       WHERE id = $1`,
      [id, session.id],
    )
    await writeAudit(client, {
      userId: audit.userId, action: 'transfer.approve', entityType: 'stock_transfer', entityId: id,
      oldValues: { status: 'requested' }, newValues: { status: 'approved' },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
  })
  return await getTransferById(session, id)
}

export async function rejectTransfer(session: SessionUser, id: string, reason: string, audit: AuditContext) {
  await withTransaction(async (client) => {
    const transfer = await lockTransfer(client, id)
    assertLocationAccess(session, transfer.from_location_id)
    if (transfer.status !== 'requested') {
      throw apiError(409, 'Hanya transfer yang menunggu persetujuan yang dapat ditolak.', { code: 'TRANSFER_STATE' })
    }
    if (transfer.requested_by === session.id) {
      throw apiError(403, 'Penolakan transfer harus dilakukan oleh pengguna lain selain pemohon.', { code: 'SELF_APPROVAL' })
    }
    await releaseTransferReservations(client, transfer)
    await client.query(
      `UPDATE stock_transfers
       SET status = 'rejected', rejection_reason = $2, rejected_by = $3, rejected_at = now(), updated_at = now()
       WHERE id = $1`,
      [id, reason, session.id],
    )
    await writeAudit(client, {
      userId: audit.userId, action: 'transfer.reject', entityType: 'stock_transfer', entityId: id,
      oldValues: { status: 'requested' }, newValues: { status: 'rejected', rejection_reason: reason },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
  })
  return await getTransferById(session, id)
}

// ===========================================================================
// Pembatalan (sebelum barang dikirim)
// ===========================================================================
export async function cancelTransfer(session: SessionUser, id: string, audit: AuditContext) {
  await withTransaction(async (client) => {
    const transfer = await lockTransfer(client, id)
    if (!canAccessLocation(session, transfer.from_location_id) && !canAccessLocation(session, transfer.to_location_id)) {
      throw apiError(403, 'Anda tidak memiliki akses ke transfer ini.', { code: 'LOCATION_FORBIDDEN' })
    }
    if (transfer.status !== 'requested' && transfer.status !== 'approved') {
      throw apiError(409, 'Transfer hanya dapat dibatalkan sebelum barang dikirim.', { code: 'TRANSFER_STATE' })
    }
    await releaseTransferReservations(client, transfer)
    await client.query(
      `UPDATE stock_transfers SET status = 'cancelled', updated_at = now() WHERE id = $1`,
      [id],
    )
    await writeAudit(client, {
      userId: audit.userId, action: 'transfer.cancel', entityType: 'stock_transfer', entityId: id,
      oldValues: { status: transfer.status }, newValues: { status: 'cancelled' },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
  })
  return await getTransferById(session, id)
}

// ===========================================================================
// Pengiriman: konsumsi batch FIFO sumber, serial menjadi in_transit
// ===========================================================================
export async function shipTransfer(session: SessionUser, id: string, audit: AuditContext) {
  await withTransaction(async (client) => {
    const transfer = await lockTransfer(client, id)
    assertLocationAccess(session, transfer.from_location_id)
    if (transfer.status !== 'approved') {
      throw apiError(409, 'Hanya transfer yang sudah disetujui yang dapat dikirim.', { code: 'TRANSFER_STATE' })
    }

    const items = await client.query<{
      id: string; variant_id: string; quantity: number; is_serialized: boolean; product_name: string; variant_name: string
    }>(
      `SELECT ti.id, ti.variant_id, ti.quantity, p.is_serialized, p.name AS product_name, v.name AS variant_name
       FROM stock_transfer_items ti
       JOIN product_variants v ON v.id = ti.variant_id
       JOIN products p ON p.id = v.product_id
       WHERE ti.transfer_id = $1
       ORDER BY ti.sort_order ASC, ti.created_at ASC`,
      [id],
    )
    if (items.rows.length === 0) throw apiError(409, 'Transfer tidak memiliki item.', { code: 'TRANSFER_STATE' })

    let transferValue = 0
    for (const item of items.rows) {
      const quantity = item.quantity
      let layers: ConsumedLayer[] = []

      if (item.is_serialized) {
        const serials = await client.query<{ serial_id: string; serial_number: string; batch_id: string | null; status: string; location_id: string | null; reserved_transfer_id: string | null }>(
          `SELECT tis.serial_id, tis.serial_number, s.batch_id, s.status, s.location_id, s.reserved_transfer_id
           FROM stock_transfer_item_serials tis
           JOIN inventory_serials s ON s.id = tis.serial_id
           WHERE tis.transfer_item_id = $1
           ORDER BY tis.serial_number ASC
           FOR UPDATE OF s`,
          [item.id],
        )
        if (serials.rows.length !== quantity) throw stockStateError()
        for (const serial of serials.rows) {
          if (serial.status !== 'reserved' || serial.reserved_transfer_id !== transfer.id || serial.location_id !== transfer.from_location_id) {
            throw apiError(409, `Nomor seri ${serial.serial_number} tidak lagi dalam status dipesan untuk transfer ini.`, { code: 'SERIAL_UNAVAILABLE' })
          }
        }

        // Kelompokkan nomor seri berdasarkan batch asal, lalu kurangi sisa batch tersebut.
        const groups = new Map<string, string[]>()
        const orphans: string[] = []
        for (const serial of serials.rows) {
          if (serial.batch_id) {
            const list = groups.get(serial.batch_id) ?? []
            list.push(serial.serial_id)
            groups.set(serial.batch_id, list)
          } else {
            orphans.push(serial.serial_id)
          }
        }
        for (const [batchId, serialIds] of groups) {
          const batchResult = await client.query<{ id: string; batch_code: string; unit_cost: string; qty_remaining: number; expiry_date: string | null }>(
            `SELECT id, batch_code, unit_cost, qty_remaining, to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date
             FROM inventory_batches
             WHERE id = $1 AND location_id = $2 AND variant_id = $3 AND qty_remaining >= $4
             FOR UPDATE`,
            [batchId, transfer.from_location_id, item.variant_id, serialIds.length],
          )
          const batch = batchResult.rows[0]
          if (!batch) {
            throw apiError(409, `Batch untuk nomor seri ${item.product_name} — ${item.variant_name} tidak mencukupi.`, { code: 'INSUFFICIENT_STOCK' })
          }
          await client.query('UPDATE inventory_batches SET qty_remaining = qty_remaining - $2 WHERE id = $1', [batch.id, serialIds.length])
          layers.push({
            batch_id: batch.id, batch_code: batch.batch_code, unit_cost: Number(batch.unit_cost),
            quantity: serialIds.length, expiry_date: batch.expiry_date,
          })
        }
        if (orphans.length > 0) {
          const fallback = await consumeFifoBatches(client, item.variant_id, transfer.from_location_id, orphans.length, `${item.product_name} — ${item.variant_name}`)
          layers = mergeLayers([...layers, ...fallback])
        }

        const moved = await client.query(
          `UPDATE inventory_serials
           SET status = 'in_transit', location_id = NULL, reserved_transfer_id = NULL, updated_at = now()
           WHERE id = ANY($1::uuid[]) AND status = 'reserved' AND reserved_transfer_id = $2`,
          [serials.rows.map((serial) => serial.serial_id), transfer.id],
        )
        if (moved.rowCount !== quantity) throw stockStateError()
      } else {
        layers = await consumeFifoBatches(client, item.variant_id, transfer.from_location_id, quantity, `${item.product_name} — ${item.variant_name}`)
      }

      await consumeReservedStock(client, item.variant_id, transfer.from_location_id, quantity)

      let itemValue = 0
      for (let layerIndex = 0; layerIndex < layers.length; layerIndex += 1) {
        const layer = layers[layerIndex]!
        itemValue += layer.quantity * layer.unit_cost
        await client.query(
          `INSERT INTO stock_transfer_item_layers
             (transfer_item_id, source_batch_id, batch_code, unit_cost, quantity, expiry_date, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [item.id, layer.batch_id, layer.batch_code, layer.unit_cost, layer.quantity, layer.expiry_date, layerIndex],
        )
      }
      itemValue = roundMoney(itemValue)
      transferValue += itemValue

      await insertMovement(client, {
        variantId: item.variant_id,
        locationId: transfer.from_location_id,
        movementType: 'transfer_out',
        quantityDelta: -quantity,
        unitCost: roundMoney(itemValue / quantity),
        valueDelta: -itemValue,
        referenceType: 'stock_transfer',
        referenceId: transfer.id,
        referenceNumber: transfer.transfer_number,
        notes: item.is_serialized ? `${quantity} nomor seri` : `Kirim ${layers.length} batch`,
        actorId: audit.userId,
      })
    }

    await client.query(
      `UPDATE stock_transfers
       SET status = 'in_transit', shipped_by = $2, shipped_at = now(), total_cost = $3, updated_at = now()
       WHERE id = $1`,
      [id, session.id, roundMoney(transferValue)],
    )
    await writeAudit(client, {
      userId: audit.userId, action: 'transfer.ship', entityType: 'stock_transfer', entityId: id,
      oldValues: { status: 'approved' }, newValues: { status: 'in_transit', total_cost: roundMoney(transferValue) },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
  })
  return await getTransferById(session, id)
}

// ===========================================================================
// Penerimaan: batch baru di lokasi tujuan, serial kembali in_stock
// ===========================================================================
export async function receiveTransfer(session: SessionUser, id: string, audit: AuditContext) {
  await withTransaction(async (client) => {
    const transfer = await lockTransfer(client, id)
    assertLocationAccess(session, transfer.to_location_id)
    if (transfer.status !== 'in_transit') {
      throw apiError(409, 'Hanya transfer yang sedang dalam perjalanan yang dapat diterima.', { code: 'TRANSFER_STATE' })
    }

    const items = await client.query<{
      id: string; variant_id: string; quantity: number; is_serialized: boolean; product_name: string; variant_name: string
    }>(
      `SELECT ti.id, ti.variant_id, ti.quantity, p.is_serialized, p.name AS product_name, v.name AS variant_name
       FROM stock_transfer_items ti
       JOIN product_variants v ON v.id = ti.variant_id
       JOIN products p ON p.id = v.product_id
       WHERE ti.transfer_id = $1
       ORDER BY ti.sort_order ASC, ti.created_at ASC`,
      [id],
    )
    if (items.rows.length === 0) throw apiError(409, 'Transfer tidak memiliki item.', { code: 'TRANSFER_STATE' })

    for (const item of items.rows) {
      const layersResult = await client.query<{
        id: string; source_batch_id: string | null; batch_code: string; unit_cost: string; quantity: number; expiry_date: string | null
      }>(
        `SELECT id, source_batch_id, batch_code, unit_cost, quantity, to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date
         FROM stock_transfer_item_layers
         WHERE transfer_item_id = $1
         ORDER BY sort_order ASC, created_at ASC`,
        [item.id],
      )
      const layers = layersResult.rows
      const layerQuantity = layers.reduce((sum, layer) => sum + layer.quantity, 0)
      if (layers.length === 0 || layerQuantity !== item.quantity) throw stockStateError()

      const batchMap = new Map<string, string>()
      const destinationBatchIds: string[] = []
      let itemValue = 0
      let itemCostQuantity = 0

      for (const layer of layers) {
        const destResult = await client.query<{ id: string }>(
          `INSERT INTO inventory_batches
             (variant_id, location_id, batch_code, source_batch_id, source_transfer_id, unit_cost, qty_in, qty_remaining,
              expiry_date, received_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, now())
           RETURNING id`,
          [item.variant_id, transfer.to_location_id, layer.batch_code, layer.source_batch_id, transfer.id, layer.unit_cost, layer.quantity, layer.expiry_date],
        )
        const destBatchId = destResult.rows[0]!.id
        await client.query('UPDATE stock_transfer_item_layers SET destination_batch_id = $2 WHERE id = $1', [layer.id, destBatchId])
        if (layer.source_batch_id && !batchMap.has(layer.source_batch_id)) batchMap.set(layer.source_batch_id, destBatchId)
        destinationBatchIds.push(destBatchId)
        await increaseStock(client, item.variant_id, transfer.to_location_id, layer.quantity)
        itemValue += layer.quantity * Number(layer.unit_cost)
        itemCostQuantity += layer.quantity
      }
      itemValue = roundMoney(itemValue)

      if (item.is_serialized) {
        const serials = await client.query<{ serial_id: string; batch_id: string | null; status: string; reserved_transfer_id: string | null }>(
          `SELECT tis.serial_id, s.batch_id, s.status, s.reserved_transfer_id
           FROM stock_transfer_item_serials tis
           JOIN inventory_serials s ON s.id = tis.serial_id
           WHERE tis.transfer_item_id = $1
           ORDER BY tis.serial_number ASC
           FOR UPDATE OF s`,
          [item.id],
        )
        if (serials.rows.length !== item.quantity) throw stockStateError()
        for (const serial of serials.rows) {
          if (serial.status !== 'in_transit' || serial.reserved_transfer_id) throw stockStateError()
          const destBatchId = (serial.batch_id ? batchMap.get(serial.batch_id) : undefined) ?? destinationBatchIds[0]!
          await client.query(
            `UPDATE inventory_serials
             SET status = 'in_stock', location_id = $2, batch_id = $3, reserved_transfer_id = NULL,
                 received_at = now(), updated_at = now()
             WHERE id = $1`,
            [serial.serial_id, transfer.to_location_id, destBatchId],
          )
        }
      }

      await insertMovement(client, {
        variantId: item.variant_id,
        locationId: transfer.to_location_id,
        batchId: destinationBatchIds[0]!,
        movementType: 'transfer_in',
        quantityDelta: item.quantity,
        unitCost: roundMoney(itemValue / Math.max(1, itemCostQuantity)),
        valueDelta: itemValue,
        referenceType: 'stock_transfer',
        referenceId: transfer.id,
        referenceNumber: transfer.transfer_number,
        notes: item.is_serialized ? `${item.quantity} nomor seri` : `Terima ${layers.length} batch`,
        actorId: audit.userId,
      })
    }

    await client.query(
      `UPDATE stock_transfers
       SET status = 'received', received_by = $2, received_at = now(), updated_at = now()
       WHERE id = $1`,
      [id, session.id],
    )
    await writeAudit(client, {
      userId: audit.userId, action: 'transfer.receive', entityType: 'stock_transfer', entityId: id,
      oldValues: { status: 'in_transit' }, newValues: { status: 'received' },
      ipAddress: audit.ipAddress, userAgent: audit.userAgent,
    })
  })
  return await getTransferById(session, id)
}
