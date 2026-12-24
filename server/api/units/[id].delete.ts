import { defineEventHandler } from 'h3'
import { deactivateUnit } from '../../services/catalog'
import { getUuidParam, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'units:write')
  const id = getUuidParam(event, 'id', 'Satuan tidak ditemukan.')
  return await deactivateUnit(id, { userId: user.id, ...requestMeta(event) })
})
