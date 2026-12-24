import { defineEventHandler } from 'h3'
import { getSession } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await getSession(event)
  return { user }
})
