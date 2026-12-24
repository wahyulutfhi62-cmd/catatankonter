import type { H3Event } from 'h3'
import { apiError } from './http'

export const ROLE_CODES = ['super_admin', 'warehouse_admin', 'supervisor', 'counter_staff'] as const
export type RoleCode = (typeof ROLE_CODES)[number]

/** Alias role lama yang masih didukung agar kompatibel dengan kode sebelumnya. */
export const LEGACY_ROLE_MAP: Record<string, RoleCode> = {
  owner: 'super_admin',
  admin: 'warehouse_admin',
  manager: 'supervisor',
  staff: 'counter_staff',
}

export function normalizeRoleCode(code: string): string {
  return LEGACY_ROLE_MAP[code] ?? code
}

export interface SessionLocation {
  id: string
  code: string
  name: string
  type: 'warehouse' | 'counter'
}

export interface SessionUser {
  id: string
  email: string
  name: string
  phone: string | null
  /** Role utama (kompatibel dengan field `role` pada sesi sebelumnya). */
  role: RoleCode
  roleName: string
  roles: RoleCode[]
  permissions: string[]
  allLocations: boolean
  locations: SessionLocation[]
}

export function hasPermission(permissions: string[], required: string): boolean {
  return permissions.includes('*') || permissions.includes(required)
}

export function hasAnyPermission(permissions: string[], required: string[]): boolean {
  return required.length === 0 || required.some((permission) => hasPermission(permissions, permission))
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
type PermissionMap = Partial<Record<Method, string | null>>

interface RouteRule {
  pattern: RegExp
  permissions: PermissionMap
}

const readWrite = (read: string, write: string): PermissionMap => ({
  GET: read, POST: write, PUT: write, PATCH: write, DELETE: write,
})

/**
 * Peta izin per endpoint API. Endpoint yang tidak terdaftar di sini akan ditolak (default-deny),
 * sehingga endpoint baru wajib didaftarkan secara eksplisit.
 * Nilai null berarti cukup terautentikasi tanpa permission khusus.
 */
const ROUTE_RULES: RouteRule[] = [
  { pattern: /^\/api\/dashboard$/, permissions: { GET: 'dashboard:read' } },
  { pattern: /^\/api\/products(?:\/[^/]+)?$/, permissions: readWrite('products:read', 'products:write') },
  { pattern: /^\/api\/categories(?:\/[^/]+)?$/, permissions: readWrite('categories:read', 'categories:write') },
  { pattern: /^\/api\/units(?:\/[^/]+)?$/, permissions: readWrite('units:read', 'units:write') },
  { pattern: /^\/api\/locations(?:\/[^/]+)?$/, permissions: readWrite('locations:read', 'locations:write') },
  { pattern: /^\/api\/users(?:\/[^/]+)?$/, permissions: readWrite('users:read', 'users:write') },
  { pattern: /^\/api\/roles$/, permissions: { GET: 'users:read' } },

  // Persediaan
  { pattern: /^\/api\/suppliers(?:\/[^/]+)?$/, permissions: readWrite('suppliers:read', 'suppliers:write') },
  { pattern: /^\/api\/inventory$/, permissions: { GET: 'inventory:read' } },
  { pattern: /^\/api\/inventory\/summary$/, permissions: { GET: 'inventory:read' } },
  { pattern: /^\/api\/inventory\/variants$/, permissions: { GET: 'inventory:read' } },
  { pattern: /^\/api\/inventory\/movements$/, permissions: { GET: 'inventory:read' } },
  { pattern: /^\/api\/inventory\/serials$/, permissions: { GET: 'inventory:read' } },
  { pattern: /^\/api\/inventory\/min-stock$/, permissions: { PUT: 'inventory:write' } },
  { pattern: /^\/api\/qr\/image$/, permissions: { GET: 'qr:read' } },
  { pattern: /^\/api\/qr\/labels$/, permissions: { POST: 'qr:generate' } },
  { pattern: /^\/api\/receipts\/[^/]+\/post$/, permissions: { POST: 'receipts:write' } },
  {
    pattern: /^\/api\/receipts(?:\/[^/]+)?$/,
    permissions: { GET: 'receipts:read', POST: 'receipts:write', PUT: 'receipts:write', DELETE: 'receipts:write' },
  },
  { pattern: /^\/api\/transfers\/[^/]+\/(?:approve|reject)$/, permissions: { POST: 'transfers:approve' } },
  { pattern: /^\/api\/transfers\/[^/]+\/receive$/, permissions: { POST: 'transfers:receive' } },
  { pattern: /^\/api\/transfers\/[^/]+\/(?:ship|cancel)$/, permissions: { POST: 'transfers:write' } },
  { pattern: /^\/api\/transfers(?:\/[^/]+)?$/, permissions: { GET: 'transfers:read', POST: 'transfers:write' } },

  // Point of Sale (Tahap 4)
  { pattern: /^\/api\/shifts(?:\/[^/]+)?$/, permissions: { GET: 'shifts:read', POST: 'shifts:open', PUT: 'shifts:close', DELETE: null } },
  { pattern: /^\/api\/shifts\/[^/]+\/close$/, permissions: { PUT: 'shifts:close' } },
  { pattern: /^\/api\/sales(?:\/[^/]+)?$/, permissions: { GET: 'sales:read', POST: 'sales:create' } },
  { pattern: /^\/api\/sales\/[^/]+\/void$/, permissions: { POST: 'sales:void' } },
  { pattern: /^\/api\/reservations(?:\/[^/]+)?$/, permissions: { GET: 'reservations:read', POST: 'reservations:write' } },
  { pattern: /^\/api\/reservations\/[^/]+\/complete$/, permissions: { POST: 'reservations:write' } },
  { pattern: /^\/api\/reservations\/[^/]+\/cancel$/, permissions: { POST: 'reservations:write' } },
]

/** Prefix API yang boleh diakses tanpa sesi. */
const PUBLIC_API_PREFIXES = ['/api/health', '/api/auth/login', '/api/auth/me', '/api/auth/logout']

export function normalizeApiPath(rawPath: string): string {
  const pathname = rawPath.split('?')[0] ?? '/'
  if (pathname.length > 1) return pathname.replace(/\/+$/, '')
  return pathname
}

export function isPublicApi(rawPath: string): boolean {
  const path = normalizeApiPath(rawPath)
  return PUBLIC_API_PREFIXES.some((prefix) => path === prefix)
}

export function isProtectedApi(rawPath: string): boolean {
  const path = normalizeApiPath(rawPath)
  return path === '/api' || path.startsWith('/api/')
}

export function resolveRoutePermission(method: string, rawPath: string): { matched: boolean; permission: string | null } {
  const path = normalizeApiPath(rawPath)
  const upperMethod = method.toUpperCase() as Method
  for (const rule of ROUTE_RULES) {
    if (rule.pattern.test(path)) {
      if (upperMethod in rule.permissions) {
        return { matched: true, permission: rule.permissions[upperMethod] ?? null }
      }
      return { matched: false, permission: null }
    }
  }
  return { matched: false, permission: null }
}

export function getEventSession(event: H3Event): SessionUser | undefined {
  return (event.context as { auth?: SessionUser }).auth
}

export function requirePermission(event: H3Event, permission: string): SessionUser {
  const user = getEventSession(event)
  if (!user) throw apiError(401, 'Sesi Anda telah berakhir. Silakan masuk kembali.')
  if (!hasPermission(user.permissions, permission)) {
    throw apiError(403, 'Anda tidak memiliki izin untuk melakukan tindakan ini.', { code: 'FORBIDDEN' })
  }
  return user
}

/** Memastikan pengguna hanya mengakses data lokasi yang menjadi cakupannya. */
export function canAccessLocation(user: SessionUser, locationId: string | null | undefined): boolean {
  if (!locationId) return user.allLocations
  if (user.allLocations) return true
  return user.locations.some((location) => location.id === locationId)
}

export function assertLocationAccess(user: SessionUser, locationId: string): void {
  if (canAccessLocation(user, locationId)) return
  throw apiError(403, 'Anda tidak memiliki akses ke lokasi ini.', { code: 'LOCATION_FORBIDDEN' })
}

/**
 * Menentukan daftar lokasi yang boleh dibaca untuk query daftar.
 * Bila lokasi diminta di luar cakupan pengguna, permintaan ditolak 403.
 */
export function resolveScopedLocationIds(user: SessionUser, requestedLocationId?: string | null): string[] {
  if (requestedLocationId) {
    assertLocationAccess(user, requestedLocationId)
    return [requestedLocationId]
  }
  return user.locations.map((location) => location.id)
}
