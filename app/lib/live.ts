import { useSyncExternalStore } from 'react'
import { live, liveVersion, setLive, STANDARD, type Live } from '../../shared/live'
import { store } from './browser'

/** The finished pages show the prices the shop was built with. What the owner changed since then arrives here and redraws them. */
const KEY = 'solvane-shop'
const listeners = new Set<() => void>()

export function applyLive({ rules, own }: Live) {
  const next = JSON.stringify({ rules, own })
  if (next === JSON.stringify(live())) return
  setLive({ rules, own })
  store('sessionStorage').set(KEY, next)
  listeners.forEach((f) => f())
}
/** The next page of the same visit starts with today's prices at once. */
export function recallLive() {
  try {
    const saved = JSON.parse(store('sessionStorage').get(KEY) ?? 'null') as Live | null
    const fits = saved && Object.keys(saved.rules).sort().join() === Object.keys(live().rules).sort().join()
    if (fits && Array.isArray(saved.own)) applyLive(saved)
  } catch { /* unreadable: the answer of the server comes anyway */ }
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
/** Changes with every new set of prices. Zero while a finished page wakes up, so its first drawing matches. */
export const useLive = () => useSyncExternalStore(subscribe, liveVersion, () => 0)
export const isStandard = () => live() === STANDARD
