import { createHash, randomBytes } from 'node:crypto'
import { deleteCookie, getCookie, getRequestProtocol, setCookie, type H3Event } from 'h3'
import type { Pool, PoolClient } from 'pg'
import { apiError, requestMeta } from './http'
import { normalizeRoleCode, ROLE_CODES, type RoleCode, type SessionLocation, type SessionUser } from './rbac'

export const SESSION_COOKIE_NAME = 'inventory_session'
const LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1000

export function sessionTtlSeconds(): number {
  const config = useRuntimeConfig()
  const hours = Number(config.sessionTtlHours ?? 8)
  return (Number.isFinite(hours) && hours > 0 ? hours : 8) * 60 * 60
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

interface UserRow {
  id: string
  email: string
  name: string
  phone: string | null
}

interface AssignmentRow {
  role_code: string
  role_name: string
  location_id: string | null
  is_primary: boolean
}

/**
 * Menyusun objek sesi dari database: role, cakupan lokasi, dan seluruh permission.
 * Data selalu diambil segar dari DB sehingga perubahan role/lokasi langsung berlaku.
 */
export async function buildSessionUser(userId: string, db: Pool | PoolClient = getPool()): Promise<SessionUser | null> {
  const userResult = await db.query<UserRow>(
    `SELECT id, email, name, phone FROM users WHERE id = $1 AND is_active = true`,
    [userId],
  )
  const user = userResult.rows[0]
  if (!user) return null

  const assignmentsResult = await db.query<AssignmentRow>(
    `SELECT r.code AS role_code, r.name AS role_name, ur.location_id, ur.is_primary
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = $1
     ORDER BY ur.is_primary DESC, r.code`,
    [userId],
  )
  const assignments = assignmentsResult.rows
  if (assignments.length === 0) return null

  const permissionsResult = await db.query<{ code: string }>(
    `SELECT DISTINCT p.code
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = $1
     ORDER BY p.code`,
    [userId],
  )

  const normalizedAssignments = assignments.map((assignment) => ({
    ...assignment,
    role_code: normalizeRoleCode(assignment.role_code),
  }))
  const roleCodes = [...new Set(normalizedAssignments.map((assignment) => assignment.role_code))]
    .filter((code): code is RoleCode => (ROLE_CODES as readonly string[]).includes(code))
  const primary = normalizedAssignments[0]!
  const primaryRole = normalizeRoleCode(primary.role_code) as RoleCode

  const allLocations = normalizedAssignments.some(
    (assignment) => assignment.role_code === 'super_admin' || assignment.location_id === null,
  )
  const scopedLocationIds = [...new Set(
    normalizedAssignments
      .map((assignment) => assignment.location_id)
      .filter((id): id is string => Boolean(id)),
  )]

  let locations: SessionLocation[]
  if (allLocations) {
    const result = await db.query<SessionLocation>(
      `SELECT id, code, name, type FROM locations
       WHERE is_active = true
       ORDER BY CASE WHEN type = 'warehouse' THEN 0 ELSE 1 END, code`,
    )
    locations = result.rows
  } else if (scopedLocationIds.length > 0) {
    const result = await db.query<SessionLocation>(
      `SELECT id, code, name, type FROM locations
       WHERE is_active = true AND id = ANY($1::uuid[])
       ORDER BY CASE WHEN type = 'warehouse' THEN 0 ELSE 1 END, code`,
      [scopedLocationIds],
    )
    locations = result.rows
  } else {
    locations = []
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    role: primaryRole,
    roleName: primary.role_name,
    roles: roleCodes.length > 0 ? roleCodes : [primaryRole],
    permissions: permissionsResult.rows.map((row) => row.code),
    allLocations,
    locations,
  }
}

/** Membaca sesi dari cookie dan memvalidasinya ke database. */
export async function getSession(event: H3Event): Promise<SessionUser | null> {
  const token = getCookie(event, SESSION_COOKIE_NAME)
  if (!token) return null
  const tokenHash = hashSessionToken(token)

  const sessionResult = await getPool().query<{ user_id: string; last_seen_at: Date }>(
    `SELECT s.user_id, s.last_seen_at
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > now()
       AND u.is_active = true`,
    [tokenHash],
  )
  const session = sessionResult.rows[0]
  if (!session) return null

  const user = await buildSessionUser(session.user_id)
  if (!user) return null

  if (Date.now() - new Date(session.last_seen_at).getTime() > LAST_SEEN_UPDATE_INTERVAL_MS) {
    void getPool().query('UPDATE user_sessions SET last_seen_at = now() WHERE token_hash = $1', [tokenHash]).catch(() => undefined)
  }
  return user
}

/** Membuat sesi baru di database dan memasang cookie httpOnly. */
export async function createSession(event: H3Event, userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url')
  const ttl = sessionTtlSeconds()
  const meta = requestMeta(event)
  const expiresAt = new Date(Date.now() + ttl * 1000)

  await getPool().query(
    `INSERT INTO user_sessions (user_id, token_hash, expires_at, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, hashSessionToken(token), expiresAt, meta.ip, meta.userAgent],
  )

  setCookie(event, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    // Hanya tandai Secure bila permintaan memang melalui HTTPS (langsung atau via reverse proxy),
    // agar build produksi tetap bisa diuji di localhost via HTTP.
    secure: getRequestProtocol(event, { xForwardedProto: true }) === 'https',
    path: '/',
    maxAge: ttl,
  })
}

/** Mencabut sesi aktif pada cookie saat ini dan menghapus cookie. */
export async function revokeCurrentSession(event: H3Event): Promise<string | null> {
  const token = getCookie(event, SESSION_COOKIE_NAME)
  if (token) {
    await getPool().query(
      'UPDATE user_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
      [hashSessionToken(token)],
    )
  }
  deleteCookie(event, SESSION_COOKIE_NAME, { path: '/' })
  return token ? hashSessionToken(token) : null
}

/** Mencabut seluruh sesi milik pengguna (mis. saat dinonaktifkan). */
export async function revokeAllUserSessions(userId: string, db: Pool | PoolClient = getPool()): Promise<void> {
  await db.query('UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId])
}

/** Mengambil pengguna dari konteks request; fallback ke pembacaan sesi. */
export async function requireUser(event: H3Event): Promise<SessionUser> {
  const cached = (event.context as { auth?: SessionUser }).auth
  if (cached) return cached
  const user = await getSession(event)
  if (!user) throw apiError(401, 'Sesi Anda telah berakhir. Silakan masuk kembali.')
  return user
}
