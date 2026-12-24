import { defineEventHandler } from 'h3'
import { updateReceipt } from '../../services/receipts'
import { getUuidParam, parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { receiptInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'receipts:write')
  const id = getUuidParam(event, 'id', 'Penerimaan barang tidak ditemukan.')
  const body = await parseBody(event, receiptInputSchema)
  return await updateReceipt(user, id, body, { userId: user.id, ...requestMeta(event) })
})
