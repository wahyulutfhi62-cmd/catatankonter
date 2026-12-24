import { defineEventHandler } from 'h3'
import { listProducts } from '../../services/catalog'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { productListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'products:read')
  const query = parseQuery(event, productListQuerySchema)
  return await listProducts(query)
})
