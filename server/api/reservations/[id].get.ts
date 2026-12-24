import { defineEventHandler } from 'h3'
import { getReservationById } from '../../services/pos'
import { getUuidParam } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'reservations:read')
  const id = getUuidParam(event, 'id', 'Reservasi tidak ditemukan.')
  return await getReservationById(user, id)
})
