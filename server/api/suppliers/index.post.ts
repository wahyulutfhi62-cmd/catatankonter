import { defineEventHandler, setResponseStatus } from 'h3'
import { createSupplier } from '../../services/suppliers'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { supplierInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'suppliers:write')
  const body = await parseBody(event, supplierInputSchema)
  const supplier = await createSupplier(body, { userId: user.id, ...requestMeta(event) })
  setResponseStatus(event, 201)
  return supplier
})
