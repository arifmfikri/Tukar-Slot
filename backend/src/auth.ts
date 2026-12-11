import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

export const demoEmails = {
  seller: 'penjual@tukarslot.test',
  buyer: 'pembeli@tukarslot.test',
  organizer: 'panitia@tukarslot.test',
}

const parameters = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, parameters, (error, key) => error ? reject(error) : resolve(key))
  })
}

export function acceptablePassword(value: unknown): value is string {
  return typeof value === 'string' && Array.from(value).length >= 12 && Buffer.byteLength(value) <= 128
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return 'scrypt-v1$' + salt.toString('hex') + '$' + (await derive(password, salt)).toString('hex')
}

export async function verifyPassword(password: string, stored: string) {
  const [version, salt, key] = stored.split('$')
  if (version !== 'scrypt-v1' || !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(key)) {
    return false
  }
  const derived = await derive(password, Buffer.from(salt, 'hex'))
  return timingSafeEqual(derived, Buffer.from(key, 'hex'))
}

export const randomToken = () => randomBytes(32).toString('base64url')
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

export function equalToken(left: string | undefined, right: string) {
  return typeof left === 'string' && /^[A-Za-z0-9_-]{43}$/.test(left) &&
    timingSafeEqual(Buffer.from(left), Buffer.from(right))
}

export function normalizeEmail(value: unknown) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined
}

export function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
}

// Nilai dummy dengan parameter hash yang sama agar login email asing tetap menjalankan scrypt.
export const dummyPassword = 'scrypt-v1$' + '1'.repeat(32) + '$' + '0'.repeat(128)
