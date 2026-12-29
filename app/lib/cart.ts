import { useSyncExternalStore } from 'react'
import shop from '../../config/shop.json'
import type { Selection } from '../../shared/catalogue'
import type { Line } from '../../shared/pricing'

/** The cart lives in the visitor's browser only: product and part ids and counts. No price is ever stored. */
const KEY = 'solvane-cart'
const EMPTY: Line[] = []
let lines: Line[] | null = null
const listeners = new Set<() => void>()

const isLine = (x: unknown): x is Line => {
  const l = x as Line
  return typeof l?.product === 'string' && Array.isArray(l.skus) && l.skus.every((s) => typeof s === 'string') && Number.isInteger(l.qty)
    && l.qty >= 1 && l.qty <= shop.maxPerLine
}

function load(): Line[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { at: number; lines: unknown[] } | null
    if (!saved) return EMPTY
    if (Date.now() - saved.at > shop.cartDays * 86_400_000) { localStorage.removeItem(KEY); return EMPTY }
    return saved.lines.filter(isLine).slice(0, shop.maxLines)
  } catch {
    return EMPTY
  }
}

function save(next: Line[]) {
  lines = next
  try {
    if (next.length) localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), lines: next }))
    else localStorage.removeItem(KEY)
  } catch { /* Private windows can refuse storage. The cart then lasts as long as the page. */ }
  listeners.forEach((f) => f())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const other = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) { lines = load(); listener() }
  }
  // A page that the browser kept in memory may show a cart that was paid in the meantime.
  const back = (e: PageTransitionEvent) => { if (e.persisted) { lines = load(); listener() } }
  window.addEventListener('storage', other)
  window.addEventListener('pageshow', back)
  return () => { listeners.delete(listener); window.removeEventListener('storage', other); window.removeEventListener('pageshow', back) }
}

const same = (a: { product: string; skus: Selection }, b: { product: string; skus: Selection }) =>
  a.product === b.product && a.skus.join() === b.skus.join()
const now = () => (lines ??= load())

export const cart = {
  /** False when the cart is full. Then nothing was added, and the page has to say so. */
  add(product: string, skus: Selection): boolean {
    const found = now().find((l) => same(l, { product, skus }))
    if (found ? found.qty >= shop.maxPerLine : now().length >= shop.maxLines) return false
    if (found) cart.set(found, found.qty + 1)
    else save([...now(), { product, skus, qty: 1 }])
    return true
  },
  set(line: Line, qty: number) {
    save(qty < 1 ? now().filter((l) => !same(l, line)) : now().map((l) => (same(l, line) ? { ...l, qty: Math.min(qty, shop.maxPerLine) } : l)))
  },
  clear: () => save(EMPTY),
  lines: () => now(),
}

export const useCart = () => useSyncExternalStore(subscribe, now, () => EMPTY)
