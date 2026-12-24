import { defineEventHandler } from 'h3'
import { listMovements } from '../../services/inventory'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { movementListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'inventory:read')
  const query = parseQuery(event, movementListQuerySchema)
  return await listMovements(user, query)
})
