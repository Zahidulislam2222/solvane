const text = new TextEncoder()
export const toHex = (buffer: ArrayBuffer | Uint8Array) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')
const fromHex = (hex: string) => new Uint8Array((hex.match(/../g) ?? []).map((x) => parseInt(x, 16)))

export async function sha256(value: string) {
  return toHex(await crypto.subtle.digest('SHA-256', text.encode(value)))
}
export async function hmac(secret: string, value: string) {
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return toHex(await crypto.subtle.sign('HMAC', key, text.encode(value)))
}
export const randomToken = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
/** Takes the same time wherever the first difference is. */
export function sameText(a: string, b: string) {
  let difference = a.length ^ b.length
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0)
  return difference === 0
}

/** The secret part of an order link. It can be made again from the order id, so a repeated checkout gives the same link. */
export const orderToken = (secret: string, orderId: string) => hmac(secret, `order-link:${orderId}`)
export const threadToken = (secret: string, threadId: string) => hmac(secret, `thread-link:${threadId}`)

const boxKey = async (secret: string) =>
  crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', text.encode(`box:${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt'])
/** Locks a value that the shop itself has to read again, such as the key of an authenticator app. */
export async function lock(secret: string, value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return `${toHex(iv)}.${toHex(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await boxKey(secret), text.encode(value)))}`
}
export async function unlock(secret: string, locked: string) {
  const [iv, body] = locked.split('.')
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromHex(iv!) }, await boxKey(secret), fromHex(body!)))
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const newTotpSecret = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => BASE32[b % 32]).join('')
/** One six-digit code of RFC 6238: SHA-1 and 30 seconds, which is what every authenticator app understands. */
export async function totpCode(secret: string, step: number) {
  const bits = [...secret].map((c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('')
  const raw = new Uint8Array((bits.match(/.{8}/g) ?? []).map((x) => parseInt(x, 2)))
  const counter = new DataView(new ArrayBuffer(8))
  counter.setUint32(0, Math.floor(step / 2 ** 32))
  counter.setUint32(4, step >>> 0)
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter.buffer))
  const at = mac[19]! & 15
  const number = ((mac[at]! & 127) << 24) | (mac[at + 1]! << 16) | (mac[at + 2]! << 8) | mac[at + 3]!
  return String(number % 1_000_000).padStart(6, '0')
}

const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
export const readable = (length: number) => [...crypto.getRandomValues(new Uint8Array(length))].map((b) => LETTERS[b % LETTERS.length]).join('')
/** Short number that people can read out. No letters that look alike. */
export const orderNumber = () => `SV-${readable(8)}`
