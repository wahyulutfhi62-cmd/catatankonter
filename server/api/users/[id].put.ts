import { defineEventHandler } from 'h3'
import { updateUser } from '../../services/users'
import { getUuidParam, parseBody, requestMeta } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { userUpdateSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const actor = requirePermission(event, 'users:write')
  const id = getUuidParam(event, 'id', 'Pengguna tidak ditemukan.')
  const body = await parseBody(event, userUpdateSchema)
  return await updateUser(actor.id, id, body, { userId: actor.id, ...requestMeta(event) })
})
