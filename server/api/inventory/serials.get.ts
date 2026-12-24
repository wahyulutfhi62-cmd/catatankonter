import { defineEventHandler } from 'h3'
import { listSerials } from '../../services/inventory'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { serialListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'inventory:read')
  const query = parseQuery(event, serialListQuerySchema)
  return await listSerials(user, query)
})
