import { defineEventHandler } from 'h3'
import { listReceipts } from '../../services/receipts'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { receiptListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'receipts:read')
  const query = parseQuery(event, receiptListQuerySchema)
  return await listReceipts(user, query)
})
