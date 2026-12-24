import { defineEventHandler } from 'h3'
import { listCategories } from '../../services/catalog'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { categoryListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'categories:read')
  const query = parseQuery(event, categoryListQuerySchema)
  return await listCategories(query)
})
