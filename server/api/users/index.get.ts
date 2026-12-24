import { defineEventHandler } from 'h3'
import { listUsers } from '../../services/users'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { userListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'users:read')
  const query = parseQuery(event, userListQuerySchema)
  return await listUsers(query)
})
