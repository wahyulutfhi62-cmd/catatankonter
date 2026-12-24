import { defineEventHandler } from 'h3'
import { updateCategory } from '../../services/catalog'
import { getUuidParam, parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { categoryInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'categories:write')
  const id = getUuidParam(event, 'id', 'Kategori tidak ditemukan.')
  const body = await parseBody(event, categoryInputSchema)
  return await updateCategory(id, body, { userId: user.id, ...requestMeta(event) })
})
