import { defineEventHandler } from 'h3'
import { getUserById } from '../../services/users'
import { getUuidParam } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'users:read')
  const id = getUuidParam(event, 'id', 'Pengguna tidak ditemukan.')
  return await getUserById(id)
})
