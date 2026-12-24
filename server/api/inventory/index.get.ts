import { defineEventHandler } from 'h3'
import { listInventory } from '../../services/inventory'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { inventoryListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'inventory:read')
  const query = parseQuery(event, inventoryListQuerySchema)
  return await listInventory(user, query)
})
