import { defineEventHandler, setResponseStatus } from 'h3'
import { createCategory } from '../../services/catalog'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { categoryInputSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const user = requirePermission(event, 'categories:write')
  const body = await parseBody(event, categoryInputSchema)
  const category = await createCategory(body, { userId: user.id, ...requestMeta(event) })
  setResponseStatus(event, 201)
  return category
})
