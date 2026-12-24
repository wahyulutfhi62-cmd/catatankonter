import { defineEventHandler } from 'h3'
import { updateProduct } from '../../services/catalog'
import { getUuidParam, parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { productInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'products:write')
  const id = getUuidParam(event, 'id', 'Produk tidak ditemukan.')
  const body = await parseBody(event, productInputSchema)
  return await updateProduct(id, body, { userId: user.id, ...requestMeta(event) })
})
