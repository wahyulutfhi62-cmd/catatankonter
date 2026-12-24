import { defineEventHandler } from 'h3'
import { getDashboardInventory } from '../../services/inventory'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'inventory:read')
  return await getDashboardInventory(user)
})
