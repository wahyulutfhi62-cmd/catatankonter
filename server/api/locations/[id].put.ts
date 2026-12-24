import { defineEventHandler } from 'h3'
import { updateLocation } from '../../services/locations'
import { getUuidParam, parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { locationInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'locations:write')
  const id = getUuidParam(event, 'id', 'Lokasi tidak ditemukan.')
  const body = await parseBody(event, locationInputSchema)
  return await updateLocation(id, body, { userId: user.id, ...requestMeta(event) })
})
