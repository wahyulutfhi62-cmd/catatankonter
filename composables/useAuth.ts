import type { SessionUser } from '~/types'

export function useAuth() {
  const user = useState<SessionUser | null>('auth.user', () => null)
  const initialized = useState<boolean>('auth.initialized', () => false)
  const requestFetch = useRequestFetch()

  async function fetchSession(force = false): Promise<SessionUser | null> {
    if (initialized.value && !force) return user.value
    try {
      const response = await requestFetch<{ user: SessionUser | null }>('/api/auth/me')
      user.value = response.user ?? null
    } catch {
      user.value = null
    } finally {
      initialized.value = true
    }
    return user.value
  }

  function setUser(value: SessionUser | null) {
    user.value = value
    initialized.value = true
  }

  /** Cek apakah pengguna memiliki permission. Bila array, cukup salah satu (any-of). */
  function can(permission?: string | string[]): boolean {
    if (!permission) return true
    if (!user.value) return false
    const required = Array.isArray(permission) ? permission : [permission]
    return required.some((item) => user.value!.permissions.includes(item) || user.value!.permissions.includes('*'))
  }

  function canAll(permissions: string[]): boolean {
    return permissions.every((permission) => can(permission))
  }

  async function logout() {
    try {
      await requestFetch('/api/auth/logout', { method: 'POST' })
    } catch {
      // Sesi lokal tetap dibersihkan meskipun permintaan gagal.
    }
    setUser(null)
    await navigateTo('/login')
  }

  return { user, initialized, fetchSession, setUser, can, canAll, logout }
}
