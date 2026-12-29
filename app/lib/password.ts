import service from '../../config/service.json'

/**
 * The password itself never leaves this device. The slow part (600,000 rounds) runs here, and only its result travels.
 * The server mixes that result with its own secret before it stores anything.
 */
export async function proofOf(password: string, salt: string): Promise<string> {
  const text = (t: string) => new TextEncoder().encode(t)
  const key = await crypto.subtle.importKey('raw', text(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text(salt), iterations: service.account.passwordRounds }, key, 256)
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const SHORTEST = 10
const COMMON = /^(.)\1+$|^(?:password|motdepasse|qwerty|azerty|solvane|lunettes|sunglasses|iloveyou|letmein|welcome|bienvenue|1234567890?|0123456789|abcdefghij?)[\d!?.*#$]*$/i
/** Long beats complicated. Refused is only what is guessed first. */
export function weakness(password: string, email: string, name: string): 'short' | 'personal' | 'common' | null {
  if ([...password].length < SHORTEST) return 'short'
  const low = password.toLowerCase()
  if (COMMON.test(password)) return 'common'
  const personal = [email.split('@')[0]!, ...name.split(/\s+/)].map((x) => x.toLowerCase()).filter((x) => x.length >= 4)
  return personal.some((x) => low.includes(x) && low.length - x.length < 6) ? 'personal' : null
}
