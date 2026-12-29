import { useEffect, useState } from 'react'
import type { Line, Mode } from '../../../shared/pricing'
import { lastAttempt } from '../checkout/attempt'
import { ApiError, api, type ServerQuote } from '../../lib/api'

export type QuoteState = { quote: ServerQuote | null; error: ApiError | null; busy: boolean }

/** The total always comes from the server. The last good one stays visible while a new one is on its way. */
export function useQuote(active: boolean, lines: Line[], mode: Mode, postal: string | null, attempt = 0, code: string | null = null): QuoteState {
  const [state, setState] = useState<QuoteState>({ quote: null, error: null, busy: false })
  const key = JSON.stringify([lines, mode, postal, code])
  useEffect(() => {
    if (!active || !lines.length) { setState({ quote: null, error: null, busy: false }); return }
    const stop = new AbortController()
    setState((s) => ({ ...s, busy: true }))
    const wait = setTimeout(() => {
      api.quote(lines, mode, postal, code, code ? lastAttempt() : null, stop.signal).then(
        (quote) => { if (!stop.signal.aborted) setState({ quote, error: null, busy: false }) },
        (error: unknown) => { if (!stop.signal.aborted) setState({ quote: null, error: error instanceof ApiError ? error : new ApiError('closed'), busy: false }) },
      )
    }, 180)
    return () => { clearTimeout(wait); stop.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key holds lines, mode, postal and code
  }, [active, key, attempt])
  return state
}
