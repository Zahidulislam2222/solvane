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

export async function attemptFor(input: { lines: Line[]; mode: Mode; postal: string | null; language: string }): Promise<string> {
  // The server also looks at the first three characters only. The full postal code is never kept.
  const content = JSON.stringify([input.lines, input.mode, input.postal?.slice(0, 3) ?? null, input.language])
  const old = read()
  if (old?.content === content) return old.id
  if (old?.order) {
    const { order } = old
    const answer = await api.release(order).catch(() => null)
    if (answer && !OPEN_OR_GONE.includes(answer.state)) throw new AlreadyPaid(order)
  }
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
export const openOrder = () => read()?.order ?? null
export const forgetAttempt = () => disk().remove(KEY)
