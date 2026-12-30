import type { Rules } from '../../shared/live'
import { money, skuName } from '../../shared/naming'

/** What the server writes into the activity list, in plain words. */
export const ACTION: Record<string, string> = {
  'order-prepared': 'Prepared', 'order-sent': 'Sent', 'tracking-corrected': 'Tracking corrected', 'order-closed': 'Finished', 'order-cancelled': 'Cancelled', refund: 'Refund', 'address-changed': 'Address corrected',
  'return-asked': 'Return asked', 'return-accepted': 'Return accepted', 'return-refused': 'Return refused', 'return-received': 'Return arrived', 'stock-changed': 'Stock changed', 'message-answered': 'Message answered',
  'review-shown': 'Review shown', 'review-hidden': 'Review hidden', 'review-deleted': 'Review deleted', 'settings-changed': 'Settings changed', 'code-made': 'Code made', 'code-on': 'Code switched on', 'code-off': 'Code switched off',
  'person-invited': 'Invited to the team', 'person-changed': 'Team access changed', 'password-link': 'Password link made', 'customer-locked': 'Customer locked', 'customer-unlocked': 'Customer unlocked', 'customer-erased': 'Personal data deleted on request', 'customer-two-step-off': 'Two-step sign-in of a customer turned off',
  'product-added': 'Product added', 'product-changed': 'Product changed', 'product-deleted': 'Product deleted', 'orders-exported': 'Orders exported', 'own-email-changed': 'Own email address changed', 'own-password-changed': 'Own password changed',
  'two-step-on': 'Two-step sign-in on', 'two-step-off': 'Two-step sign-in off',
}

export type Entry = { who: string; action: string; subject: string; detail: string }
const ACCESS: Record<string, string> = { owner: 'is an owner now', staff: 'is staff now', off: 'access switched off', on: 'access switched on', 'two-step-off': 'two-step sign-in off' }
/** The first owner is made by a tool, before anyone can sign in. */
export const whoOf = (a: Entry) => (a.who === 'tools/first-owner' ? 'First setup' : a.who)
/** What it was about, in words an owner knows: never an internal number. */
export function aboutOf({ action, subject, detail }: Entry): { text: string; link?: string } {
  if (action === 'message-answered') return { text: 'Open the message', link: `/staff/message?id=${subject}` }
  // The subject is only the number of the review. Entries from before 31 December 2026 do not name the product.
  if (action.startsWith('review-')) return { text: detail }
  if (action === 'settings-changed') return { text: detail }
  if (action === 'orders-exported') return { text: 'All orders, without names and addresses' }
  if (action === 'person-changed') return { text: `${subject}: ${ACCESS[detail] ?? detail}` }
  if (action === 'person-invited') return { text: `${subject}, as ${detail}` }
  if (action === 'stock-changed') {
    const name = skuName('en', subject)
    return { text: `${name === subject ? 'An added product' : name}: ${detail}` }
  }
  const text = [subject, action === 'refund' ? money('en', Math.round(Number(detail) * 100)) : detail].filter(Boolean).join(': ')
  return subject.startsWith('SV-') ? { text, link: `/staff/orders?search=${subject}` } : { text }
}

const TICKS = { open: 'orders', reviews: 'reviews', staffRefunds: 'refunds by staff', twoStepForTeam: 'two-step sign-in for everyone' } as const
/** What someone changed on the settings page, for the activity list. */
export function settingsChange(before: Rules, after: Rules): string {
  const other = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b)
  const list = (Object.keys(TICKS) as (keyof typeof TICKS)[]).filter((k) => before[k] !== after[k]).map((k) => `${TICKS[k]} ${after[k] ? 'on' : 'off'}`)
  if (before.banner.on !== after.banner.on) list.push(`line at the top ${after.banner.on ? 'on' : 'off'}`)
  else if (other(before.banner.text, after.banner.text)) list.push('text of the line at the top')
  if (Object.keys(after.delivery.fees).some((k) => before.delivery.fees[k] !== after.delivery.fees[k])) list.push('delivery fees')
  if (before.delivery.freeFrom !== after.delivery.freeFrom) list.push(`free delivery from ${money('en', after.delivery.freeFrom)}`)
  if (before.returnDays !== after.returnDays) list.push(`days for returns ${after.returnDays}`)
  if (before.lowStock !== after.lowStock) list.push(`warning from ${after.lowStock} left`)
  if (other(before.pickup, after.pickup)) list.push('pickup text')
  if (other(before.closedNote, after.closedNote)) list.push('text while closed')
  // The shop keeps 120 letters. What does not fit is counted, never cut in the middle of a word.
  for (let shown = list.length; shown > 0; shown--) {
    const text = list.slice(0, shown).join(', ') + (shown < list.length ? ` and ${list.length - shown} more` : '')
    if (text.length <= 120) return text
  }
  return 'saved without a change'
}
