import type { H3Event } from 'h3'
import { createSession, getSession, revokeCurrentSession, buildSessionUser } from '../utils/auth'
import { writeAudit } from '../utils/audit'
import { getPool } from '../utils/db'
import { apiError, requestMeta } from '../utils/http'
import { verifyPassword } from '../utils/password'
import type { SessionUser } from '../utils/rbac'

const MAX_FAILED_ATTEMPTS = 5
const LOCK_MINUTES = 15

interface LoginRow {
  id: string
  email: string
  password_hash: string
  is_active: boolean
  locked_until: Date | null
}

/** Memverifikasi kredensial, mengelola lockout, membuat sesi, dan mencatat audit. */
export async function loginUser(event: H3Event, email: string, password: string): Promise<SessionUser> {
  const pool = getPool()
  const meta = requestMeta(event)
  const result = await pool.query<LoginRow>(
    `SELECT id, email, password_hash, is_active, locked_until
     FROM users WHERE lower(email) = lower($1)`,
    [email],
  )
  const user = result.rows[0]

  if (!user) {
    await writeAudit(pool, {
      action: 'auth.login_failed',
      entityType: 'auth',
      newValues: { email, reason: 'invalid_credentials' },
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    })
    throw apiError(401, 'Email atau kata sandi salah.', { code: 'INVALID_CREDENTIALS' })
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    const minutes = Math.max(1, Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 60000))
    throw apiError(423, `Terlalu banyak percobaan login. Coba lagi dalam ${minutes} menit.`, { code: 'ACCOUNT_LOCKED' })
  }

  const passwordValid = await verifyPassword(password, user.password_hash)

  if (!passwordValid || !user.is_active) {
    const failure = await pool.query<{ failed_login_attempts: number; locked_until: Date | null }>(
      `UPDATE users
       SET failed_login_attempts = CASE
             WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
             ELSE failed_login_attempts + 1
           END,
           locked_until = CASE
             WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_login_attempts + 1 END) >= $2
               THEN now() + ($3 || ' minutes')::interval
             ELSE NULL
           END,
           updated_at = now()
       WHERE id = $1
       RETURNING failed_login_attempts, locked_until`,
      [user.id, MAX_FAILED_ATTEMPTS, String(LOCK_MINUTES)],
    )
    const locked = failure.rows[0]?.locked_until && new Date(failure.rows[0].locked_until).getTime() > Date.now()
    await writeAudit(pool, {
      userId: user.id,
      action: 'auth.login_failed',
      entityType: 'auth',
      entityId: user.id,
      newValues: { email, reason: user.is_active ? 'invalid_credentials' : 'inactive_account', locked },
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    })
    if (locked) {
      throw apiError(423, `Terlalu banyak percobaan login. Coba lagi dalam ${LOCK_MINUTES} menit.`, { code: 'ACCOUNT_LOCKED' })
    }
    throw apiError(401, 'Email atau kata sandi salah.', { code: 'INVALID_CREDENTIALS' })
  }

  const sessionUser = await buildSessionUser(user.id)
  if (!sessionUser) {
    throw apiError(403, 'Akun Anda belum memiliki role yang ditugaskan. Hubungi Super Admin.', { code: 'NO_ROLE_ASSIGNED' })
  }

  await pool.query(
    `UPDATE users
     SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now(), updated_at = now()
     WHERE id = $1`,
    [user.id],
  )
  await createSession(event, user.id)
  await writeAudit(pool, {
    userId: user.id,
    action: 'auth.login',
    entityType: 'auth',
    entityId: user.id,
    newValues: { email: user.email },
    ipAddress: meta.ip,
    userAgent: meta.userAgent,
  })

  return sessionUser
}

/** Mencabut sesi saat ini dan mencatat logout. */
export async function logoutUser(event: H3Event): Promise<void> {
  const session = await getSession(event).catch(() => null)
  const meta = requestMeta(event)
  const tokenHash = await revokeCurrentSession(event)
  if (session) {
    await writeAudit(getPool(), {
      userId: session.id,
      action: 'auth.logout',
      entityType: 'auth',
      entityId: session.id,
      newValues: { sessionRevoked: Boolean(tokenHash) },
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    })
  }
}
