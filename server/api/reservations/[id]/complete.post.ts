import { defineEventHandler, setResponseStatus } from 'h3'
import { completeReservation } from '../../../services/pos'
import { getUuidParam } from '../../../utils/http'
import { requestMeta } from '../../../utils/http'
import { requirePermission } from '../../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'reservations:write')
  const id = getUuidParam(event, 'id', 'Reservasi tidak ditemukan.')
  const reservation = await completeReservation(user, id, {
    userId: user.id,
    ipAddress: requestMeta(event).ipAddress,
    userAgent: requestMeta(event).userAgent,
  })
  setResponseStatus(event, 200)
  return reservation
})
