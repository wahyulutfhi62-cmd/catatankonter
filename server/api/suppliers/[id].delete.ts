import { defineEventHandler } from 'h3'
import { deactivateSupplier } from '../../services/suppliers'
import { getUuidParam, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'suppliers:write')
  const id = getUuidParam(event, 'id', 'Pemasok tidak ditemukan.')
  return await deactivateSupplier(id, { userId: user.id, ...requestMeta(event) })
})
