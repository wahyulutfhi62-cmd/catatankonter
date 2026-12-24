import { defineEventHandler } from 'h3'
import { postReceipt } from '../../../services/receipts'
import { getUuidParam, requestMeta } from '../../../utils/http'
import { requirePermission } from '../../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'receipts:write')
  const id = getUuidParam(event, 'id', 'Penerimaan barang tidak ditemukan.')
  return await postReceipt(user, id, { userId: user.id, ...requestMeta(event) })
})
