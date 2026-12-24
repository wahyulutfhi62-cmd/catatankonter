import { defineEventHandler } from 'h3'
import { logoutUser } from '../../services/auth'

export default defineEventHandler(async (event) => {
  await logoutUser(event)
  return { success: true }
})
