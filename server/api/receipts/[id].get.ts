import { defineEventHandler } from 'h3'
import { getReceiptById } from '../../services/receipts'
import { getUuidParam } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'receipts:read')
  const id = getUuidParam(event, 'id', 'Penerimaan barang tidak ditemukan.')
  return await getReceiptById(user, id)
})
