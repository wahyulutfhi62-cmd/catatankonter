import { defineEventHandler } from 'h3'
import { loginUser } from '../../services/auth'
import { parseBody } from '../../utils/http'
import { loginSchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  const body = await parseBody(event, loginSchema)
  const user = await loginUser(event, body.email, body.password)
  return { user }
})
