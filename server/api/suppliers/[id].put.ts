import { defineEventHandler } from 'h3'
import { updateSupplier } from '../../services/suppliers'
import { getUuidParam, parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { supplierInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'suppliers:write')
  const id = getUuidParam(event, 'id', 'Pemasok tidak ditemukan.')
  const body = await parseBody(event, supplierInputSchema)
  return await updateSupplier(id, body, { userId: user.id, ...requestMeta(event) })
})
