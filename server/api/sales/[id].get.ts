import { defineEventHandler } from 'h3'
import { getSaleById } from '../../services/pos'
import { getUuidParam } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'sales:read')
  const id = getUuidParam(event, 'id', 'Penjualan tidak ditemukan.')
  return await getSaleById(user, id)
})
