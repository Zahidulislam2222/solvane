import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Language } from '../../content/names'
import { ask, send } from './api'
import { store } from './browser'

export type Self = {
  email: string; name: string; role: 'customer' | 'staff' | 'owner'; language: Language; confirmed: boolean; twoStep: boolean
  phone: string | null; street: string | null; unit: string | null; city: string | null; postal: string | null; created: number
}
/** Only a note for the menu ("Account" or "Sign in"). It opens nothing: the real key is a cookie that no script can read. */
const FLAG = 'solvane-signed-in'
/** undefined: not asked yet. null: not signed in. */
let me: Self | null | undefined
let asking: Promise<void> | null = null
/** The shop gave no answer. The page says so and offers to ask again. */
let failed = false
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  // Signed out in another tab.
  const other = (e: StorageEvent) => { if (e.key === FLAG || e.key === null) { me = undefined; asking = null; listener() } }
  window.addEventListener('storage', other)
  return () => { listeners.delete(listener); window.removeEventListener('storage', other) }
}

export function setMe(next: Self | null) {
  me = next
  failed = false
  if (next) store('localStorage').set(FLAG, '1')
  else store('localStorage').remove(FLAG)
  tell()
}
const load = () => {
  asking ??= ask<{ me: Self | null }>('/account').then((r) => setMe(r.me)).catch(() => { asking = null; failed = true; tell() })
}
export const useMeFailed = () => useSyncExternalStore(subscribe, () => failed, () => false)
export function askMeAgain() {
  failed = false
  tell()
  load()
}
/** `wanted`: this page needs the answer. Other pages never ask, so a guest causes no request. */
export function useMe(wanted = true): Self | null | undefined {
  const now = useSyncExternalStore(subscribe, () => me, () => undefined)
  useEffect(() => { if (wanted && now === undefined) load() }, [wanted, now])
  return now
}
export const useSignedIn = () => useSyncExternalStore(subscribe, () => store('localStorage').get(FLAG) === '1', () => false)
/** A form that the account fills in must not be sent before that happened: it would be refused for boxes that fill themselves a moment later.
    After a few seconds it goes on without the account, so a lost connection locks nobody out. */
export function useFillingIn(me: Self | null | undefined, signedIn: boolean) {
  const [over, setOver] = useState(false)
  useEffect(() => {
    const end = setTimeout(() => setOver(true), 4000)
    return () => clearTimeout(end)
  }, [])
  return signedIn && me === undefined && !over
}
/** keepalive: on a shared computer people press this and close the page at once. The request must still arrive, or the next person is signed in. */
export async function signOut() {
  await ask('/account/sign-out', send({}, { keepalive: true }))
  asking = null
  setMe(null)
}
