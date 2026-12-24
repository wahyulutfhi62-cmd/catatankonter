import { defineEventHandler, setResponseStatus } from 'h3'
import { createTransfer } from '../../services/transfers'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { transferInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'transfers:write')
  const body = await parseBody(event, transferInputSchema)
  const transfer = await createTransfer(user, body, { userId: user.id, ...requestMeta(event) })
  setResponseStatus(event, 201)
  return transfer
})
