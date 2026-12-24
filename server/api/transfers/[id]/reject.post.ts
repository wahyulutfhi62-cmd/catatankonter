import { defineEventHandler } from 'h3'
import { rejectTransfer } from '../../../services/transfers'
import { getUuidParam, parseBody, requestMeta } from '../../../utils/http'
import { requirePermission } from '../../../utils/rbac'
import { transferRejectSchema } from '../../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'transfers:approve')
  const id = getUuidParam(event, 'id', 'Transfer stok tidak ditemukan.')
  const body = await parseBody(event, transferRejectSchema)
  return await rejectTransfer(user, id, body.reason, { userId: user.id, ...requestMeta(event) })
})
