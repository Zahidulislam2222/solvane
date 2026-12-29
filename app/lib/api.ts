import { useEffect, useState } from 'react'
import type { Language } from '../../content/names'
import type { Line, Mode, Quote } from '../../shared/pricing'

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

async function ask<T>(path: string, options: RequestInit & { wait?: number } = {}): Promise<T> {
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
const send = (body: unknown, more: object = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, ...more })

export type ShopInfo = { stock: Record<string, number>; email: boolean; guide: boolean }
export type ServerQuote = Quote & { short: string[] }
export type OrderView = {
  number: string; state: string; created: number; mode: Mode; area: string | null; language: Language; email: string | null
  subtotal: number; discount: number; delivery: number; taxes: { id: string; amount: number }[]; total: number; deleted: number
  lines: { product: string; skus: string[]; qty: number; unit: number }[]
}
export type OrderLink = { id: string; key: string }

export const api = {
  shop: () => ask<ShopInfo>('/shop'),
  quote: (lines: Line[], mode: Mode, postal: string | null, signal?: AbortSignal) => ask<ServerQuote>('/quote', send({ lines, mode, postal }, { signal })),
  checkout: (input: { attempt: string; lines: Line[]; mode: Mode; postal: string | null; email: string | null; language: Language }) =>
    ask<{ id: string; token: string; url: string }>('/checkout', send(input, { wait: 20_000 })),
  order: ({ id, key }: OrderLink) => ask<OrderView>(`/orders/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${key}` } }),
  release: ({ id, key }: OrderLink) => ask<{ state: string }>(`/orders/${encodeURIComponent(id)}/release`,
    { method: 'POST', headers: { authorization: `Bearer ${key}` } }),
  guide: (question: string, earlier: string[], language: Language, signal: AbortSignal) =>
    ask<{ answer: string; products: string[]; person: boolean }>('/guide', send({ question, earlier, language }, { signal, wait: 25_000 })),
  count: (reason: string) => { void fetch(`/api/count/${reason}`, { method: 'POST', keepalive: true }).catch(() => undefined) },
}

let known: { at: number; info: Promise<ShopInfo> } | null = null
/** Stock and switched-on extras. Asked only when a product or the checkout opens, and kept for a minute. */
export function useShopInfo(wanted: boolean): ShopInfo | null {
  const [info, setInfo] = useState<ShopInfo | null>(null)
  useEffect(() => {
    if (!wanted) return
    let here = true
    if (!known || Date.now() - known.at > 60_000) known = { at: Date.now(), info: api.shop() }
    // Without an answer the shop still works: the server checks stock again at checkout.
    known.info.then((i) => { if (here) setInfo(i) }, () => { known = null })
    return () => { here = false }
  }, [wanted])
  return info
}
