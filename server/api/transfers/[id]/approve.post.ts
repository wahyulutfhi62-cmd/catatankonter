import { defineEventHandler } from 'h3'
import { approveTransfer } from '../../../services/transfers'
import { getUuidParam, requestMeta } from '../../../utils/http'
import { requirePermission } from '../../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'transfers:approve')
  const id = getUuidParam(event, 'id', 'Transfer stok tidak ditemukan.')
  return await approveTransfer(user, id, { userId: user.id, ...requestMeta(event) })
})
