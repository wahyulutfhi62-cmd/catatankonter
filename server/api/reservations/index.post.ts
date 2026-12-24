import { defineEventHandler, setResponseStatus } from 'h3'
import { createReservation } from '../../services/pos'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { reservationInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'reservations:write')
  const body = await parseBody(event, reservationInputSchema)
  const reservation = await createReservation(user, body, {
    userId: user.id,
    ipAddress: requestMeta(event).ipAddress,
    userAgent: requestMeta(event).userAgent,
  })
  setResponseStatus(event, 201)
  return reservation
})
