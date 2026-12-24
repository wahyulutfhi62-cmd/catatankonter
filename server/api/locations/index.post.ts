import { defineEventHandler, setResponseStatus } from 'h3'
import { createLocation } from '../../services/locations'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { locationInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'locations:write')
  const body = await parseBody(event, locationInputSchema)
  const location = await createLocation(body, { userId: user.id, ...requestMeta(event) })
  setResponseStatus(event, 201)
  return location
})
