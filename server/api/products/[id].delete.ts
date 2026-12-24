import { defineEventHandler } from 'h3'
import { deactivateProduct } from '../../services/catalog'
import { getUuidParam, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'products:write')
  const id = getUuidParam(event, 'id', 'Produk tidak ditemukan.')
  return await deactivateProduct(id, { userId: user.id, ...requestMeta(event) })
})
