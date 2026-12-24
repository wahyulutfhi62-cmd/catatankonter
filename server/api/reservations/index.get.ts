import { defineEventHandler } from 'h3'
import { listReservations } from '../../services/pos'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { reservationListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'reservations:read')
  const query = parseQuery(event, reservationListQuerySchema)
  return await listReservations(user, query)
})
