import { defineEventHandler } from 'h3'
import { getTransferById } from '../../services/transfers'
import { getUuidParam } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'transfers:read')
  const id = getUuidParam(event, 'id', 'Transfer stok tidak ditemukan.')
  return await getTransferById(user, id)
})
