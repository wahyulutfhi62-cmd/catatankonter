import { defineEventHandler } from 'h3'
import { deactivateCategory } from '../../services/catalog'
import { getUuidParam, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'categories:write')
  const id = getUuidParam(event, 'id', 'Kategori tidak ditemukan.')
  return await deactivateCategory(id, { userId: user.id, ...requestMeta(event) })
})
