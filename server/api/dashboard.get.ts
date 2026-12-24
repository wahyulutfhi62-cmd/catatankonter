import { defineEventHandler } from 'h3'
import { getDashboard } from '../services/dashboard'
import { requirePermission } from '../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'dashboard:read')
  return await getDashboard(user)
})
