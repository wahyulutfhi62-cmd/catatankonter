import type { Pool, PoolClient } from 'pg'
import type { z } from 'zod'
import { revokeAllUserSessions } from '../utils/auth'
import { writeAudit } from '../utils/audit'
import { getPool, withTransaction } from '../utils/db'
import { apiError, isUniqueViolation } from '../utils/http'
import { hashPassword } from '../utils/password'
import type { roleAssignmentSchema, userCreateSchema, userListQuerySchema, userUpdateSchema } from '../utils/validators'

type UserCreateInput = z.infer<typeof userCreateSchema>
type UserUpdateInput = z.infer<typeof userUpdateSchema>
type UserListQuery = z.infer<typeof userListQuerySchema>
type RawAssignment = z.infer<typeof roleAssignmentSchema>

interface AuditContext {
  userId: string
  ipAddress: string | null
  userAgent: string | null
}

interface NormalizedAssignment {
  role_id: string
  role_code: string
  role_name: string
  location_id: string | null
  is_primary: boolean
}

function rethrowUserError(error: unknown): never {
  if (isUniqueViolation(error, 'users_email_key')) {
    throw apiError(409, 'Email sudah terdaftar. Gunakan email lain.', { fields: { email: 'Email sudah terdaftar.' } })
  }
  throw error
}

export async function listRoles(db: Pool | PoolClient = getPool()) {
  const result = await db.query(
    `SELECT r.id, r.code, r.name, r.description, r.is_system,
            COALESCE(array_agg(p.code ORDER BY p.code) FILTER (WHERE p.id IS NOT NULL), '{}') AS permissions
     FROM roles r
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     LEFT JOIN permissions p ON p.id = rp.permission_id
     GROUP BY r.id
     ORDER BY CASE r.code WHEN 'super_admin' THEN 0 WHEN 'warehouse_admin' THEN 1 WHEN 'supervisor' THEN 2 WHEN 'counter_staff' THEN 3 ELSE 9 END, r.name`,
  )
  return result.rows
}

async function fetchAssignments(db: Pool | PoolClient, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, Record<string, unknown>[]>()
  const result = await db.query(
    `SELECT ur.user_id, ur.role_id, r.code AS role_code, r.name AS role_name, ur.location_id,
            l.code AS location_code, l.name AS location_name, ur.is_primary
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     LEFT JOIN locations l ON l.id = ur.location_id
     WHERE ur.user_id = ANY($1::uuid[])
     ORDER BY ur.is_primary DESC, r.code ASC, l.code ASC NULLS FIRST`,
    [userIds],
  )
  const map = new Map<string, Record<string, unknown>[]>()
  for (const row of result.rows) {
    const list = map.get(row.user_id) ?? []
    const { user_id: _userId, ...assignment } = row
    list.push(assignment)
    map.set(row.user_id, list)
  }
  return map
}

export async function listUsers(query: UserListQuery) {
  const pool = getPool()
  const conditions: string[] = []
  const params: unknown[] = []
  if (query.q) {
    params.push(`%${query.q}%`)
    conditions.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR COALESCE(u.phone, '') ILIKE $${params.length})`)
  }
  if (query.status) {
    params.push(query.status === 'active')
    conditions.push(`u.is_active = $${params.length}`)
  }
  if (query.role_id) {
    params.push(query.role_id)
    conditions.push(`EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_id = $${params.length})`)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const countResult = await pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM users u ${where}`, params)
  const total = countResult.rows[0]?.total ?? 0
  const usersResult = await pool.query(
    `SELECT u.id, u.name, u.email, u.phone, u.is_active, u.last_login_at, u.created_at, u.updated_at
     FROM users u
     ${where}
     ORDER BY u.is_active DESC, u.name ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  )
  const assignments = await fetchAssignments(pool, usersResult.rows.map((row) => row.id))
  const items = usersResult.rows.map((row) => ({ ...row, assignments: assignments.get(row.id) ?? [] }))
  return { items, meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) } }
}

export async function getUserById(id: string, db: Pool | PoolClient = getPool()) {
  const result = await db.query(
    `SELECT u.id, u.name, u.email, u.phone, u.is_active, u.last_login_at, u.created_at, u.updated_at
     FROM users u WHERE u.id = $1`,
    [id],
  )
  const user = result.rows[0]
  if (!user) throw apiError(404, 'Pengguna tidak ditemukan.')
  const assignments = await fetchAssignments(db, [id])
  return { ...user, assignments: assignments.get(id) ?? [] }
}

/**
 * Memvalidasi penugasan role + lokasi:
 * - role dan lokasi harus ada,
 * - Super Admin selalu berlokasi NULL (semua lokasi),
 * - Karyawan Counter wajib ditempatkan pada lokasi tertentu,
 * - hanya satu penugasan yang menjadi primary.
 */
async function normalizeAssignments(client: PoolClient, raw: RawAssignment[]): Promise<NormalizedAssignment[]> {
  const roleIds = [...new Set(raw.map((assignment) => assignment.role_id))]
  const locationIds = [...new Set(raw.map((assignment) => assignment.location_id).filter((id): id is string => Boolean(id)))]

  const rolesResult = await client.query<{ id: string; code: string; name: string }>(
    'SELECT id, code, name FROM roles WHERE id = ANY($1::uuid[])',
    [roleIds],
  )
  const roles = new Map(rolesResult.rows.map((role) => [role.id, role]))
  if (roles.size !== roleIds.length) {
    throw apiError(422, 'Role yang dipilih tidak ditemukan.', { fields: { assignments: 'Role tidak valid.' } })
  }

  const locationsResult = locationIds.length > 0
    ? await client.query<{ id: string }>('SELECT id FROM locations WHERE id = ANY($1::uuid[]) AND is_active = true', [locationIds])
    : { rows: [] as { id: string }[] }
  const validLocations = new Set(locationsResult.rows.map((location) => location.id))
  if (validLocations.size !== locationIds.length) {
    throw apiError(422, 'Lokasi yang dipilih tidak ditemukan atau sudah nonaktif.', { fields: { assignments: 'Lokasi tidak valid.' } })
  }

  const normalized: NormalizedAssignment[] = []
  const seen = new Set<string>()
  for (const assignment of raw) {
    const role = roles.get(assignment.role_id)!
    let locationId = assignment.location_id ?? null
    if (role.code === 'super_admin') locationId = null
    if (role.code === 'counter_staff' && !locationId) {
      throw apiError(422, 'Karyawan Counter wajib ditempatkan pada lokasi tertentu.', {
        fields: { assignments: 'Pilih lokasi untuk Karyawan Counter.' },
      })
    }
    const key = `${assignment.role_id}:${locationId ?? 'all'}`
    if (seen.has(key)) {
      throw apiError(422, 'Role dan lokasi yang sama tidak boleh ditugaskan dua kali.', {
        fields: { assignments: 'Penugasan duplikat.' },
      })
    }
    seen.add(key)
    normalized.push({
      role_id: role.id,
      role_code: role.code,
      role_name: role.name,
      location_id: locationId,
      is_primary: false,
    })
  }

  const primaryIndex = raw.findIndex((assignment) => assignment.is_primary)
  const chosenPrimary = primaryIndex >= 0 ? primaryIndex : 0
  normalized.forEach((assignment, index) => { assignment.is_primary = index === chosenPrimary })
  return normalized
}

async function insertAssignments(client: PoolClient, userId: string, assignments: NormalizedAssignment[]) {
  for (const assignment of assignments) {
    await client.query(
      `INSERT INTO user_roles (user_id, role_id, location_id, is_primary) VALUES ($1, $2, $3, $4)`,
      [userId, assignment.role_id, assignment.location_id, assignment.is_primary],
    )
  }
}

function summarizeAssignments(assignments: Array<{ role_code?: string; role_id?: string; location_id: string | null; is_primary?: boolean }>) {
  return assignments.map((assignment) => ({
    role_code: assignment.role_code ?? assignment.role_id,
    location_id: assignment.location_id,
    is_primary: assignment.is_primary,
  }))
}

export async function createUser(input: UserCreateInput, audit: AuditContext) {
  try {
    const passwordHash = await hashPassword(input.password)
    const userId = await withTransaction(async (client) => {
      const assignments = await normalizeAssignments(client, input.assignments)
      const userResult = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, name, phone, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [input.email, passwordHash, input.name, input.phone, input.is_active],
      )
      const id = userResult.rows[0]!.id
      await insertAssignments(client, id, assignments)
      await writeAudit(client, {
        userId: audit.userId, action: 'user.create', entityType: 'user', entityId: id,
        newValues: {
          name: input.name, email: input.email, phone: input.phone, is_active: input.is_active,
          assignments: summarizeAssignments(assignments),
        },
        ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
      return id
    })
    return await getUserById(userId)
  } catch (error) {
    rethrowUserError(error)
  }
}

export async function updateUser(actorId: string, id: string, input: UserUpdateInput, audit: AuditContext) {
  try {
    const newPasswordHash = input.password ? await hashPassword(input.password) : null
    await withTransaction(async (client) => {
      const targetResult = await client.query(
        'SELECT id, name, email, phone, is_active FROM users WHERE id = $1 FOR UPDATE',
        [id],
      )
      const target = targetResult.rows[0]
      if (!target) throw apiError(404, 'Pengguna tidak ditemukan.')

      const assignments = await normalizeAssignments(client, input.assignments)
      const oldAssignmentsResult = await client.query<{ role_code: string; role_id: string; location_id: string | null; is_primary: boolean }>(
        `SELECT r.code AS role_code, ur.role_id, ur.location_id, ur.is_primary
         FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1`,
        [id],
      )
      const oldAssignments = oldAssignmentsResult.rows
      const hadSuperAdmin = oldAssignments.some((assignment) => assignment.role_code === 'super_admin')
      const hasSuperAdmin = assignments.some((assignment) => assignment.role_code === 'super_admin')

      if (actorId === id && !input.is_active) {
        throw apiError(422, 'Anda tidak dapat menonaktifkan akun sendiri.', { fields: { is_active: 'Tidak dapat menonaktifkan akun sendiri.' } })
      }
      if (actorId === id && hadSuperAdmin && !hasSuperAdmin) {
        throw apiError(422, 'Anda tidak dapat menghapus akses Super Admin milik sendiri.', {
          fields: { assignments: 'Pertahankan role Super Admin pada akun sendiri.' },
        })
      }

      const wasActiveSuperAdmin = Boolean(target.is_active) && hadSuperAdmin
      const willBeActiveSuperAdmin = input.is_active && hasSuperAdmin
      if (wasActiveSuperAdmin && !willBeActiveSuperAdmin) {
        const othersResult = await client.query<{ total: number }>(
          `SELECT count(DISTINCT u.id)::int AS total
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id
           WHERE r.code = 'super_admin' AND u.is_active = true AND u.id <> $1`,
          [id],
        )
        if ((othersResult.rows[0]?.total ?? 0) === 0) {
          throw apiError(422, 'Sistem harus memiliki minimal satu Super Admin aktif.', {
            fields: { is_active: 'Minimal satu Super Admin aktif harus tersisa.' },
          })
        }
      }

      await client.query(
        `UPDATE users
         SET name = $2, email = $3, phone = $4, is_active = $5,
             password_hash = COALESCE($6, password_hash), updated_at = now()
         WHERE id = $1`,
        [id, input.name, input.email, input.phone, input.is_active, newPasswordHash],
      )
      await client.query('DELETE FROM user_roles WHERE user_id = $1', [id])
      await insertAssignments(client, id, assignments)

      if (id !== actorId && (newPasswordHash || !input.is_active)) {
        await revokeAllUserSessions(id, client)
      }

      await writeAudit(client, {
        userId: audit.userId, action: 'user.update', entityType: 'user', entityId: id,
        oldValues: { ...target, assignments: summarizeAssignments(oldAssignments) },
        newValues: {
          name: input.name, email: input.email, phone: input.phone, is_active: input.is_active,
          password_changed: Boolean(newPasswordHash), assignments: summarizeAssignments(assignments),
        },
        ipAddress: audit.ipAddress, userAgent: audit.userAgent,
      })
    })
    return await getUserById(id)
  } catch (error) {
    rethrowUserError(error)
  }
}
