import { defineEventHandler } from 'h3'
import { setMinStock } from '../../services/inventory'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { minStockInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'inventory:write')
  const body = await parseBody(event, minStockInputSchema)
  return await setMinStock(user, body, { userId: user.id, ...requestMeta(event) })
})
