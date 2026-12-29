import { useSyncExternalStore } from 'react'
import { ask, send } from './api'
import { store } from './browser'

/** Products someone wants to come back to. In the browser for everyone, and in the account of people who are signed in. */
const KEY = 'solvane-saved'
const NOTHING: string[] = []
let list: string[] | null = null
const listeners = new Set<() => void>()
const load = (): string[] => {
  try {
    const x = JSON.parse(store('localStorage').get(KEY) ?? '[]') as unknown
    return Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string') : NOTHING
  } catch { return NOTHING }
}
const now = () => (list ??= load())
function write(next: string[]) {
  list = next
  if (next.length) store('localStorage').set(KEY, JSON.stringify(next))
  else store('localStorage').remove(KEY)
  listeners.forEach((f) => f())
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const useSaved = () => useSyncExternalStore(subscribe, now, () => NOTHING)

export function toggleSaved(id: string, signedIn: boolean) {
  const has = now().includes(id)
  write(has ? now().filter((x) => x !== id) : [...now(), id])
  if (signedIn) void ask<{ saved: string[] }>('/account/saved', send({ add: has ? [] : [id], remove: has ? [id] : [] })).then((r) => write(r.saved), () => undefined)
}
/** What was saved before signing in joins what the account already has. */
export async function joinSaved() {
  const { saved } = await ask<{ saved: string[] }>('/account/saved', send({ add: now().slice(0, 50), remove: [] }))
  write(saved)
}
/** After signing out, the list of the account does not stay on a shared computer. */
export const forgetSaved = () => write(NOTHING)
