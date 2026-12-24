import { defineEventHandler, setResponseStatus } from 'h3'
import { createUser } from '../../services/users'
import { parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { userCreateSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const actor = requirePermission(event, 'users:write')
  const body = await parseBody(event, userCreateSchema)
  const user = await createUser(body, { userId: actor.id, ...requestMeta(event) })
  setResponseStatus(event, 201)
  return user
})
