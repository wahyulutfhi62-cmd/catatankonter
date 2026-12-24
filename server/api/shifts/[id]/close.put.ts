import { defineEventHandler, setResponseStatus } from 'h3'
import { closeShift } from '../../../services/pos'
import { getUuidParam } from '../../../utils/http'
import { parseBody, requestMeta } from '../../../utils/http'
import { requirePermission } from '../../../utils/rbac'
import { shiftCloseSchema } from '../../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'shifts:close')
  const id = getUuidParam(event, 'id', 'Shift tidak ditemukan.')
  const body = await parseBody(event, shiftCloseSchema)
  const shift = await closeShift(user, id, body, {
    userId: user.id,
    ipAddress: requestMeta(event).ipAddress,
    userAgent: requestMeta(event).userAgent,
  })
  setResponseStatus(event, 200)
  return shift
})
