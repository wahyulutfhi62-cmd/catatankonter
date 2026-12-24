import { defineEventHandler } from 'h3'
import { updateUnit } from '../../services/catalog'
import { getUuidParam, parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { unitInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'units:write')
  const id = getUuidParam(event, 'id', 'Satuan tidak ditemukan.')
  const body = await parseBody(event, unitInputSchema)
  return await updateUnit(id, body, { userId: user.id, ...requestMeta(event) })
})
