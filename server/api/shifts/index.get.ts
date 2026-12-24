import { defineEventHandler } from 'h3'
import { listShifts } from '../../services/pos'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { shiftListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'shifts:read')
  const query = parseQuery(event, shiftListQuerySchema)
  return await listShifts(user, query)
})
