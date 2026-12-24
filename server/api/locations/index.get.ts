import { defineEventHandler } from 'h3'
import { listLocations } from '../../services/locations'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { locationListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'locations:read')
  const query = parseQuery(event, locationListQuerySchema)
  return await listLocations(query)
})
