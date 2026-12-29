const text = new TextEncoder()
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')

export async function sha256(value: string) {
  return hex(await crypto.subtle.digest('SHA-256', text.encode(value)))
}

/** The secret part of an order link. It can be made again from the order id, so a repeated checkout gives the same link. */
export async function orderToken(secret: string, orderId: string) {
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, text.encode(`order-link:${orderId}`)))
}

/** Short number that people can read out. No letters that look alike. */
export function orderNumber() {
  const letters = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return `SV-${[...bytes].map((b) => letters[b % letters.length]).join('')}`
}
