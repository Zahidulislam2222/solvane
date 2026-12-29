import { useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router'

const never = () => () => undefined
const NOTHING = new URLSearchParams()
/**
 * The part of the address after "?". The finished HTML page does not know it, so the very first drawing must
 * ignore it too. Otherwise React throws the page away and starts again, in the middle of the visitor's click.
 */
export function useQuery(): ReturnType<typeof useSearchParams> {
  const [query, setQuery] = useSearchParams()
  const running = useSyncExternalStore(never, () => true, () => false)
  return [running ? query : NOTHING, setQuery]
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The visitor asked their browser to save data. */
export const savesData = () =>
  Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)
  || window.matchMedia('(prefers-reduced-data: reduce)').matches

export function store(kind: 'localStorage' | 'sessionStorage') {
  return {
    get(key: string) { try { return window[kind].getItem(key) } catch { return null } },
    set(key: string, value: string) { try { window[kind].setItem(key, value) } catch { /* storage is off */ } },
    remove(key: string) { try { window[kind].removeItem(key) } catch { /* storage is off */ } },
  }
}
