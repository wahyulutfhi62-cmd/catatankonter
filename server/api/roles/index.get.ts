import { defineEventHandler } from 'h3'
import { listRoles } from '../../services/users'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler((event) => {
  requirePermission(event, 'users:read')
  return listRoles().then((items) => ({ items }))
})
