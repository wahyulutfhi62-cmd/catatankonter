import { defineEventHandler } from 'h3'
import { listTransfers } from '../../services/transfers'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { transferListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'transfers:read')
  const query = parseQuery(event, transferListQuerySchema)
  return await listTransfers(user, query)
})
