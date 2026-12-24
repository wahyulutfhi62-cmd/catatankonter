import { defineEventHandler, setResponseStatus } from 'h3'
import { createSale } from '../../services/pos'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { saleInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'sales:create')
  const body = await parseBody(event, saleInputSchema)
  const sale = await createSale(user, body, {
    userId: user.id,
    ipAddress: requestMeta(event).ipAddress,
    userAgent: requestMeta(event).userAgent,
  })
  setResponseStatus(event, 201)
  return sale
})
