import type { PoolClient } from 'pg'
import type { z } from 'zod'
import { writeAudit } from '../utils/audit'
import { getPool, withTransaction } from '../utils/db'
import { apiError, isUniqueViolation } from '../utils/http'
import type { locationInputSchema, locationListQuerySchema } from '../utils/validators'

type LocationInput = z.infer<typeof locationInputSchema>
type LocationListQuery = z.infer<typeof locationListQuerySchema>

interface AuditContext {
  userId: string
  ipAddress: string | null
  userAgent: string | null
}

function rethrowLocationError(error: unknown): never {
  if (isUniqueViolation(error, 'locations_code_key')) {
    throw apiError(409, 'Kode lokasi sudah digunakan.', { fields: { code: 'Kode lokasi sudah digunakan.' } })
  }
  if (isUniqueViolation(error, 'locations_one_active_warehouse')) {
    throw apiError(409, 'Hanya boleh ada satu gudang utama yang aktif.', { fields: { type: 'Gudang utama aktif sudah ada.' } })
  }
  throw error
}

async function assertWarehouseAvailable(client: PoolClient, excludeId: string | null) {
  const result = await client.query<{ code: string }>(
    `SELECT code FROM locations WHERE type = 'warehouse' AND is_active = true AND ($1::uuid IS NULL OR id <> $1) LIMIT 1`,
    [excludeId],
  )
  if (result.rows[0]) {
    throw apiError(409, `Gudang utama aktif sudah ada (${result.rows[0].code}). Nonaktifkan atau ubah gudang tersebut terlebih dahulu.`, {
      fields: { type: 'Gudang utama aktif sudah ada.' },
    })
  }
}

async function activeAssignmentCount(client: PoolClient, locationId: string): Promise<number> {
  const result = await client.query<{ total: number }>(
    `SELECT count(DISTINCT ur.user_id)::int AS total
     FROM user_roles ur JOIN users u ON u.id = ur.user_id
     WHERE ur.location_id = $1 AND u.is_active = true`,
    [locationId],
  )
  return result.rows[0]?.total ?? 0
}

export async function listLocations(query: LocationListQuery) {
  const pool = getPool()
  const conditions: string[] = []
  const params: unknown[] = []
  if (query.q) {
    params.push(`%${query.q}%`)
    conditions.push(`(l.name ILIKE $${params.length} OR l.code ILIKE $${params.length} OR COALESCE(l.address, '') ILIKE $${params.length})`)
  }
  if (query.status) {
    params.push(query.status === 'active')
    conditions.push(`l.is_active = $${params.length}`)
  }
  if (query.type) {
    params.push(query.type)
    conditions.push(`l.type = $${params.length}`)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM locations l ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const result = await pool.query(
    `SELECT l.id, l.code, l.name, l.type, l.address, l.phone, l.is_active, l.created_at, l.updated_at,
            (SELECT count(DISTINCT ur.user_id)::int
             FROM user_roles ur JOIN users u ON u.id = ur.user_id
             WHERE ur.location_id = l.id AND u.is_active = true) AS staff_count
     FROM locations l
     ${where}
     ORDER BY CASE WHEN l.type = 'warehouse' THEN 0 ELSE 1 END, l.is_active DESC, l.code ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize))
  return { items: result.rows, meta: { page: query.page, pageSize: query.pageSize, total, totalPages } }
}

export async function createLocation(input: LocationInput, audit: AuditContext) {
  try {
    return await withTransaction(async (client) => {
      if (input.type === 'warehouse' && input.is_active) await assertWarehouseAvailable(client, null)
      const result = await client.query(
        `INSERT INTO locations (code, name, type, address, phone, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, code, name, type, address, phone, is_active, created_at, updated_at`,
        [input.code, input.name, input.type, input.address, input.phone, input.is_active],
      )
      const location = result.rows[0]
      await writeAudit(client, {
        userId: audit.userId, action: 'location.create', entityType: 'location', entityId: location.id,
        newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      return { ...location, staff_count: 0 }
    })
  } catch (error) {
    rethrowLocationError(error)
  }
}

export async function updateLocation(id: string, input: LocationInput, audit: AuditContext) {
  try {
    return await withTransaction(async (client) => {
      const existingResult = await client.query('SELECT * FROM locations WHERE id = $1 FOR UPDATE', [id])
      const existing = existingResult.rows[0]
      if (!existing) throw apiError(404, 'Lokasi tidak ditemukan.')

      if (input.type === 'warehouse' && input.is_active) await assertWarehouseAvailable(client, id)
      if (existing.is_active && !input.is_active) {
        const assigned = await activeAssignmentCount(client, id)
        if (assigned > 0) {
          throw apiError(409, `Lokasi masih ditugaskan ke ${assigned} pengguna aktif. Pindahkan pengguna terlebih dahulu.`, {
            fields: { is_active: 'Masih ada pengguna aktif di lokasi ini.' },
          })
        }
      }

      const result = await client.query(
        `UPDATE locations
         SET code = $2, name = $3, type = $4, address = $5, phone = $6, is_active = $7, updated_at = now()
         WHERE id = $1
         RETURNING id, code, name, type, address, phone, is_active, created_at, updated_at`,
        [id, input.code, input.name, input.type, input.address, input.phone, input.is_active],
      )
      const location = result.rows[0]
      await writeAudit(client, {
        userId: audit.userId, action: 'location.update', entityType: 'location', entityId: id,
        oldValues: existing, newValues: input, ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      const count = await activeAssignmentCount(client, id)
      return { ...location, staff_count: count }
    })
  } catch (error) {
    rethrowLocationError(error)
  }
}

export async function deactivateLocation(id: string, audit: AuditContext) {
  const existingResult = await getPool().query('SELECT code, name, type, address, phone FROM locations WHERE id = $1', [id])
  const existing = existingResult.rows[0]
  if (!existing) throw apiError(404, 'Lokasi tidak ditemukan.')
  return updateLocation(id, {
    code: existing.code, name: existing.name, type: existing.type, address: existing.address, phone: existing.phone, is_active: false,
  }, audit)
}
