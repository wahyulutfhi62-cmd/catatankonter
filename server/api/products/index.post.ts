import { defineEventHandler, setResponseStatus } from 'h3'
import { createProduct } from '../../services/catalog'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { productInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'products:write')
  const body = await parseBody(event, productInputSchema)
  const product = await createProduct(body, { userId: user.id, ...requestMeta(event) })
  setResponseStatus(event, 201)
  return product
})
