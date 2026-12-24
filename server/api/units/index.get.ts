import { defineEventHandler } from 'h3'
import { listUnits } from '../../services/catalog'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { unitListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'units:read')
  const query = parseQuery(event, unitListQuerySchema)
  return await listUnits(query)
})
