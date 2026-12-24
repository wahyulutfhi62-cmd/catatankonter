import { defineEventHandler, setResponseStatus } from 'h3'
import { createReceipt } from '../../services/receipts'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { receiptInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'receipts:write')
  const body = await parseBody(event, receiptInputSchema)
  const receipt = await createReceipt(user, body, { userId: user.id, ...requestMeta(event) })
  setResponseStatus(event, 201)
  return receipt
})
