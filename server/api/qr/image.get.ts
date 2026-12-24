import { defineEventHandler } from 'h3'
import { getQrImage } from '../../services/qr'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { qrImageQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'qr:read')
  const query = parseQuery(event, qrImageQuerySchema)
  return await getQrImage(user, query.type, query.code)
})
