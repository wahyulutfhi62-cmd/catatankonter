import { defineEventHandler } from 'h3'
import { listSales } from '../../services/pos'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { saleListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'sales:read')
  const query = parseQuery(event, saleListQuerySchema)
  return await listSales(user, query)
})
