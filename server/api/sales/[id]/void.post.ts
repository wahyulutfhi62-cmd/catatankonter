import { defineEventHandler, setResponseStatus } from 'h3'
import { voidSale } from '../../../services/pos'
import { getUuidParam } from '../../../utils/http'
import { parseBody, requestMeta } from '../../../utils/http'
import { requirePermission } from '../../../utils/rbac'
import { saleVoidSchema } from '../../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'sales:void')
  const id = getUuidParam(event, 'id', 'Penjualan tidak ditemukan.')
  const body = await parseBody(event, saleVoidSchema)
  const sale = await voidSale(user, id, body, {
    userId: user.id,
    ipAddress: requestMeta(event).ipAddress,
    userAgent: requestMeta(event).userAgent,
  })
  setResponseStatus(event, 200)
  return sale
})
