import { useEffect, useState } from 'react'
import type { Language } from '../../content/names'
import type { Live } from '../../shared/live'
import type { Line, Mode, Quote } from '../../shared/pricing'
import { applyLive } from './live'

/** A failed request with a reason the page has words for. */
export class ApiError extends Error {
  readonly code: string
  readonly skus: string[]
  /** The order that already exists, when that is the reason. */
  readonly order: OrderLink | null
  constructor(code: string, skus: string[] = [], order: OrderLink | null = null) {
    super(code)
    this.code = code
    this.skus = skus
    this.order = order
  }
}

export async function ask<T>(path: string, options: RequestInit & { wait?: number } = {}): Promise<T> {
  const { wait = 10_000, signal, ...rest } = options
  const limit = AbortSignal.timeout(wait)
  let response: Response
  try {
    response = await fetch(`/api${path}`, { ...rest, signal: signal ? AbortSignal.any([signal, limit]) : limit })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError('network')
  }
  // An answer can also break off in the middle. Half an answer is no answer.
  const body = await response.json().catch(() => null) as (T & { error?: string; skus?: string[]; order?: OrderLink }) | null
  if (signal?.aborted) throw signal.reason
  if (!response.ok || !body) throw new ApiError(body?.error ?? 'closed', body?.skus, body?.order)
  return body
}
export const send = (body: unknown, more: object = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, ...more })

export type ShopInfo = Live & { stock: Record<string, number>; email: boolean; guide: boolean }
export type CodeProblem = 'unknown' | 'over' | 'used-up' | 'minimum'
export type ServerQuote = Quote & { short: string[]; code: string | null; codeProblem: CodeProblem | null; codeMin: number | null }
export type Contact = { name: string; email: string; phone: string | null; street: string | null; unit: string | null; city: string | null }
export type OrderView = {
  number: string; state: string; created: number; mode: Mode; area: string | null; language: Language; email: string | null
  subtotal: number; discount: number; code: string | null; codeDiscount: number; delivery: number; taxes: { id: string; amount: number }[]; total: number; deleted: number
  name: string | null; address: string | null; sent: number | null; carrier: string | null; tracking: string | null
  refunds: { amount: number; done: boolean }[]
  returns: { state: 'asked' | 'approved' | 'refused' | 'received'; answer: string; created: number }[]
  canCancel: boolean
  /** Until when something can be sent back. Null: not now. */
  returnUntil: number | null
  /** Products of this order that have a review already. Null: reviews are not possible (yet). */
  reviewed: string[] | null
  account: 'none' | 'mine' | 'other' | 'free'
  /** `canReturn`: how many pieces are not back yet. Whether a return is possible at all says `returnUntil`. */
  lines: { line: number; product: string; skus: string[]; qty: number; unit: number; canReturn: number }[]
}
export type ReviewList = { count: number; average: number; reviews: { name: string; stars: number; text: string; language: Language; answer: string; created_at: number }[] }
export type OrderLink = { id: string; key: string }

export const api = {
  shop: () => ask<ShopInfo>('/shop'),
  quote: (lines: Line[], mode: Mode, postal: string | null, code: string | null, attempt: string | null, signal?: AbortSignal) => ask<ServerQuote>('/quote', send({ lines, mode, postal, code, attempt }, { signal })),
  checkout: (input: { attempt: string; lines: Line[]; mode: Mode; postal: string | null; language: Language; contact: Contact; code: string | null; seen: number }) =>
    ask<{ id: string; token: string; url: string }>('/checkout', send(input, { wait: 20_000 })),
  order: ({ id, key }: OrderLink) => ask<OrderView>(`/orders/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${key}` } }),
  release: ({ id, key }: OrderLink) => ask<{ state: string }>(`/orders/${encodeURIComponent(id)}/release`,
    { method: 'POST', headers: { authorization: `Bearer ${key}` } }),
  orderStep: ({ id, key }: OrderLink, step: 'cancel' | 'return' | 'keep' | 'review', body: object = {}) =>
    ask<OrderView>(`/orders/${encodeURIComponent(id)}/${step}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, wait: 20_000 }),
  guide: (question: string, earlier: string[], language: Language, signal: AbortSignal) =>
    ask<{ answer: string; products: string[]; person: boolean }>('/guide', send({ question, earlier, language }, { signal, wait: 25_000 })),
  reviews: (product: string) => ask<ReviewList>(`/reviews/${encodeURIComponent(product)}`),
  alert: (sku: string, email: string, language: Language) => ask('/alerts', send({ sku, email, language })),
  count: (reason: string) => { void fetch(`/api/count/${reason}`, { method: 'POST', keepalive: true }).catch(() => undefined) },
}

let known: { at: number; info: Promise<ShopInfo> } | null = null
/** Today's prices, stock and switched-on extras. Kept for a minute. */
export function useShopInfo(wanted: boolean): ShopInfo | null {
  const [info, setInfo] = useState<ShopInfo | null>(null)
  useEffect(() => {
    if (!wanted) return
    let here = true
    if (!known || Date.now() - known.at > 60_000) known = { at: Date.now(), info: api.shop() }
    // Without an answer the shop still works: the server checks stock again at checkout.
    known.info.then((i) => { applyLive(i); if (here) setInfo(i) }, () => { known = null })
    return () => { here = false }
  }, [wanted])
  return info
}
/** The server knows something newer than this page, for example another price. */
export async function askShopAgain() {
  known = { at: Date.now(), info: api.shop() }
  applyLive(await known.info)
}
