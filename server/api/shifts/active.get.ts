import { defineEventHandler, getQuery } from 'h3'
import { getActiveShift } from '../../services/pos'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'shifts:read')
  const query = getQuery(event)
  const locationId = query.location_id
  if (!locationId || typeof locationId !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'location_id wajib diisi.' })
  }
  return await getActiveShift(user, locationId)
})
