import { defineEventHandler } from 'h3'
import { getSession } from '../utils/auth'
import { apiError } from '../utils/http'
import { isProtectedApi, isPublicApi } from '../utils/rbac'

/**
 * Middleware autentikasi API.
 * Semua endpoint /api/* dilindungi kecuali daftar publik (health, login, logout, me).
 * Sesi dibaca dari cookie httpOnly dan divalidasi ke database.
 */
export default defineEventHandler(async (event) => {
  const path = event.path
  if (!isProtectedApi(path) || isPublicApi(path)) return

  const session = await getSession(event)
  if (!session) {
    throw apiError(401, 'Anda harus masuk terlebih dahulu untuk mengakses fitur ini.', { code: 'UNAUTHENTICATED' })
  }
  ;(event.context as { auth?: unknown }).auth = session
})
