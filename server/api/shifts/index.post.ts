import { defineEventHandler, setResponseStatus } from 'h3'
import { openShift } from '../../services/pos'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { shiftOpenSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'shifts:open')
  const body = await parseBody(event, shiftOpenSchema)
  const shift = await openShift(user, body, {
    userId: user.id,
    ipAddress: requestMeta(event).ipAddress,
    userAgent: requestMeta(event).userAgent,
  })
  setResponseStatus(event, 201)
  return shift
})
