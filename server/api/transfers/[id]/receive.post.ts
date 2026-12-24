import { defineEventHandler } from 'h3'
import { receiveTransfer } from '../../../services/transfers'
import { getUuidParam, requestMeta } from '../../../utils/http'
import { requirePermission } from '../../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'transfers:receive')
  const id = getUuidParam(event, 'id', 'Transfer stok tidak ditemukan.')
  return await receiveTransfer(user, id, { userId: user.id, ...requestMeta(event) })
})
