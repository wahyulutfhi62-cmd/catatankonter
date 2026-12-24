import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const KEY_LENGTH = 64

/** Hash kata sandi dengan scrypt bersalt acak. Format: scrypt$<saltHex>$<hashHex>. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const derived = (await scrypt(password, salt, KEY_LENGTH)) as Buffer
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`
}

/** Membandingkan kata sandi dengan hash tersimpan secara timing-safe. */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  try {
    const salt = Buffer.from(parts[1]!, 'hex')
    const expected = Buffer.from(parts[2]!, 'hex')
    if (salt.length === 0 || expected.length !== KEY_LENGTH) return false
    const derived = (await scrypt(password, salt, KEY_LENGTH)) as Buffer
    return timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}
