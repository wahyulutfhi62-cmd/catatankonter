import { defineEventHandler } from 'h3'
import { apiError } from '../utils/http'
import { getEventSession, hasPermission, isProtectedApi, isPublicApi, resolveRoutePermission } from '../utils/rbac'

/**
 * Middleware otorisasi API berbasis permission.
 * Endpoint yang tidak terdaftar pada peta aturan ditolak (default-deny).
 */
export default defineEventHandler((event) => {
  const path = event.path
  if (!isProtectedApi(path) || isPublicApi(path)) return

  const session = getEventSession(event)
  if (!session) {
    throw apiError(401, 'Anda harus masuk terlebih dahulu untuk mengakses fitur ini.', { code: 'UNAUTHENTICATED' })
  }

  const { matched, permission } = resolveRoutePermission(event.method, path)
  if (!matched) {
    throw apiError(403, 'Endpoint ini tidak tersedia untuk peran Anda.', { code: 'FORBIDDEN' })
  }
  if (permission && !hasPermission(session.permissions, permission)) {
    throw apiError(403, 'Anda tidak memiliki izin untuk mengakses fitur ini.', { code: 'FORBIDDEN' })
  }
})
