import shop from '../../../config/shop.json'
import type { Line, Mode } from '../../../shared/pricing'
import { api, type OrderLink } from '../../lib/api'
import { store } from '../../lib/browser'

/**
 * One try to pay. The same content always reuses the same number, so a double click or a lost answer cannot
 * make two orders. Changed content gets a new number, and the stock held by the old try is given back.
 */
type Attempt = { id: string; at: number; content: string; order: OrderLink | null }
const KEY = 'solvane-attempt'
const disk = () => store('localStorage')

const read = (): Attempt | null => {
  try {
    const saved = JSON.parse(disk().get(KEY) ?? 'null') as Attempt | null
    if (saved && Date.now() - saved.at < shop.attemptHours * 3_600_000) return saved
    if (saved) forgetAttempt()
  } catch { /* unreadable: as good as none */ }
  return null
}
const write = (a: Attempt) => disk().set(KEY, JSON.stringify(a))

/** The last try turned out to be paid already. The visitor must see that order, not pay a second time. */
export class AlreadyPaid extends Error {
  readonly order: OrderLink
  constructor(order: OrderLink) { super('already-paid'); this.order = order }
}
const OPEN_OR_GONE = ['new', 'waiting', 'expired', 'cancelled']

/** Gives the parts and the discount code of a try back. Whoever paid it in the meantime, perhaps in another tab, must not pay again. */
async function letGo(old: Attempt | null) {
  if (!old?.order) return
  const answer = await api.release(old.order).catch(() => null)
  if (answer && !OPEN_OR_GONE.includes(answer.state)) throw new AlreadyPaid(old.order)
}

export async function attemptFor(input: { lines: Line[]; mode: Mode; postal: string | null; language: string; code: string | null }): Promise<string> {
  // The first three characters decide about the fee. The full address is never kept in the browser.
  const content = JSON.stringify([input.lines, input.mode, input.postal?.slice(0, 3) ?? null, input.language, input.code])
  const old = read()
  if (old?.content === content) return old.id
  await letGo(old)
  const next = { id: crypto.randomUUID(), at: Date.now(), content, order: null }
  write(next)
  return next.id
}
export function rememberOrder(order: OrderLink) {
  const a = read()
  if (a) write({ ...a, order })
}
/** True when the cart still holds exactly what this try was about. A newer cart is never emptied. */
export const isAbout = (lines: Line[]) => read()?.content.startsWith(JSON.stringify([lines]).slice(0, -1)) ?? false
/** The number of the last try. It may hold the last use of a discount code, which must still count for this visitor. */
export const lastAttempt = () => read()?.id ?? null
export const openOrder = () => read()?.order ?? null
/** What was typed at checkout, so nobody types an address twice after "Back". Only for this tab, and gone after the payment. */
const DRAFT = 'solvane-checkout'
export const draft = {
  read: () => store('sessionStorage').get(DRAFT),
  write: (text: string) => store('sessionStorage').set(DRAFT, text),
  forget: () => store('sessionStorage').remove(DRAFT),
}
export const forgetAttempt = () => disk().remove(KEY)
/** The shop's price changed since this try began. Its parts and its discount code are given back first, or the next try finds them taken. */
export async function endAttempt() {
  await letGo(read())
  forgetAttempt()
}
