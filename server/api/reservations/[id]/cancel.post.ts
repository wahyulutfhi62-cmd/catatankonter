import { defineEventHandler, setResponseStatus } from 'h3'
import { cancelReservation } from '../../../services/pos'
import { getUuidParam, requestMeta } from '../../../utils/http'
import { requirePermission } from '../../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'reservations:write')
  const id = getUuidParam(event, 'id', 'Reservasi tidak ditemukan.')
  const reservation = await cancelReservation(user, id, {
    userId: user.id,
    ipAddress: requestMeta(event).ipAddress,
    userAgent: requestMeta(event).userAgent,
  })
  setResponseStatus(event, 200)
  return reservation
})
