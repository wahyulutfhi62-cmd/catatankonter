import { defineEventHandler } from 'h3'
import { getProductById } from '../../services/catalog'
import { getUuidParam } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'products:read')
  const id = getUuidParam(event, 'id', 'Produk tidak ditemukan.')
  return await getProductById(id)
})
