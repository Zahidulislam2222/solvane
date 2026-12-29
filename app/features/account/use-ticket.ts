import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { ApiError, ask, send } from '../../lib/api'
import type { Ticket } from './new-password-form'

/** The secret of the link stands after "#", so it reaches no log. This only looks; the link is used up by the button. */
export function useTicket() {
  const token = useLocation().hash.slice(1)
  const [state, setState] = useState<{ ticket: Ticket | null; problem: string | null }>({ ticket: null, problem: null })
  useEffect(() => {
    let here = true
    if (!/^[0-9a-f]{64}$/.test(token)) { setState({ ticket: null, problem: 'cut' }); return }
    ask<Ticket>('/account/ticket', send({ token })).then((ticket) => { if (here) setState({ ticket, problem: null }) },
      (e: unknown) => { if (here) setState({ ticket: null, problem: e instanceof ApiError ? e.code : 'closed' }) })
    return () => { here = false }
  }, [token])
  return { token, ...state }
}
