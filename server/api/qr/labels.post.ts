import { defineEventHandler } from 'h3'
import { generateQrLabels } from '../../services/qr'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { qrLabelsInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'qr:generate')
  const body = await parseBody(event, qrLabelsInputSchema)
  return await generateQrLabels(user, body.items, { userId: user.id, ...requestMeta(event) })
})
