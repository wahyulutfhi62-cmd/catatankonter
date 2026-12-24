import type { z } from 'zod'
import { writeAudit } from '../utils/audit'
import { getPool, withTransaction } from '../utils/db'
import { apiError, isUniqueViolation } from '../utils/http'
import type { supplierInputSchema, supplierListQuerySchema } from '../utils/validators'

type SupplierInput = z.infer<typeof supplierInputSchema>
type SupplierListQuery = z.infer<typeof supplierListQuerySchema>

interface AuditContext {
  userId: string
  ipAddress: string | null
  userAgent: string | null
}

const SUPPLIER_COLUMNS = `id, code, name, contact_person, phone, email, address, notes, is_active, created_at, updated_at`

function rethrowSupplierError(error: unknown): never {
  if (isUniqueViolation(error, 'suppliers_code_idx')) {
    throw apiError(409, 'Kode pemasok sudah digunakan.', { fields: { code: 'Kode pemasok sudah digunakan.' } })
  }
  throw error
}

export async function listSuppliers(query: SupplierListQuery) {
  const pool = getPool()
  const conditions: string[] = []
  const params: unknown[] = []
  if (query.q) {
    params.push(`%${query.q}%`)
    const n = params.length
    conditions.push(`(s.name ILIKE $${n} OR s.code ILIKE $${n} OR COALESCE(s.contact_person, '') ILIKE $${n} OR COALESCE(s.phone, '') ILIKE $${n} OR COALESCE(s.email, '') ILIKE $${n})`)
  }
  if (query.status) {
    params.push(query.status === 'active')
    conditions.push(`s.is_active = $${params.length}`)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM suppliers s ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `SELECT s.id, s.code, s.name, s.contact_person, s.phone, s.email, s.address, s.notes, s.is_active, s.created_at, s.updated_at,
            (SELECT count(*)::int FROM stock_receipts r WHERE r.supplier_id = s.id) AS receipt_count
     FROM suppliers s
     ${where}
     ORDER BY s.is_active DESC, s.name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize))
  return { items: result.rows, meta: { page: query.page, pageSize: query.pageSize, total, totalPages } }
}

export async function createSupplier(input: SupplierInput, audit: AuditContext) {
  try {
    return await withTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO suppliers (code, name, contact_person, phone, email, address, notes, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING ${SUPPLIER_COLUMNS}`,
        [input.code, input.name, input.contact_person, input.phone, input.email, input.address, input.notes, input.is_active],
      )
      const supplier = result.rows[0]
      await writeAudit(client, {
        userId: audit.userId, action: 'supplier.create', entityType: 'supplier', entityId: supplier.id,
        newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      return { ...supplier, receipt_count: 0 }
    })
  } catch (error) {
    rethrowSupplierError(error)
  }
}

export async function updateSupplier(id: string, input: SupplierInput, audit: AuditContext) {
  try {
    return await withTransaction(async (client) => {
      const existingResult = await client.query('SELECT * FROM suppliers WHERE id = $1 FOR UPDATE', [id])
      const existing = existingResult.rows[0]
      if (!existing) throw apiError(404, 'Pemasok tidak ditemukan.')

      const result = await client.query(
        `UPDATE suppliers
         SET code = $2, name = $3, contact_person = $4, phone = $5, email = $6, address = $7, notes = $8,
             is_active = $9, updated_at = now()
         WHERE id = $1
         RETURNING ${SUPPLIER_COLUMNS}`,
        [id, input.code, input.name, input.contact_person, input.phone, input.email, input.address, input.notes, input.is_active],
      )
      const supplier = result.rows[0]
      const receipts = await client.query<{ total: number }>('SELECT count(*)::int AS total FROM stock_receipts WHERE supplier_id = $1', [id])
      await writeAudit(client, {
        userId: audit.userId, action: 'supplier.update', entityType: 'supplier', entityId: id,
        oldValues: existing, newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      return { ...supplier, receipt_count: receipts.rows[0]?.total ?? 0 }
    })
  } catch (error) {
    rethrowSupplierError(error)
  }
}

/** Menonaktifkan pemasok (soft delete). Riwayat penerimaan lama tetap utuh. */
export async function deactivateSupplier(id: string, audit: AuditContext) {
  const existingResult = await getPool().query(
    'SELECT code, name, contact_person, phone, email, address, notes, is_active FROM suppliers WHERE id = $1',
    [id],
  )
  const existing = existingResult.rows[0]
  if (!existing) throw apiError(404, 'Pemasok tidak ditemukan.')
  if (!existing.is_active) {
    const receipts = await getPool().query<{ total: number }>('SELECT count(*)::int AS total FROM stock_receipts WHERE supplier_id = $1', [id])
    return { ...existing, receipt_count: receipts.rows[0]?.total ?? 0 }
  }
  return updateSupplier(id, {
    code: existing.code,
    name: existing.name,
    contact_person: existing.contact_person,
    phone: existing.phone,
    email: existing.email,
    address: existing.address,
    notes: existing.notes,
    is_active: false,
  }, audit)
}
