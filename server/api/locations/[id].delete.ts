import { defineEventHandler } from 'h3'
import { deactivateLocation } from '../../services/locations'
import { getUuidParam, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'locations:write')
  const id = getUuidParam(event, 'id', 'Lokasi tidak ditemukan.')
  return await deactivateLocation(id, { userId: user.id, ...requestMeta(event) })
})
