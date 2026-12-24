import { defineEventHandler, setResponseStatus } from 'h3'
import { createUnit } from '../../services/catalog'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { unitInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'units:write')
  const body = await parseBody(event, unitInputSchema)
  const unit = await createUnit(body, { userId: user.id, ...requestMeta(event) })
  setResponseStatus(event, 201)
  return unit
})
