import { createContext, useContext } from 'react'
import type { Self } from '../lib/me'

export type Sales = { days: { day: string; orders: number; total: number }[]; orders: number; total: number; refunded: number; tax: number; pickup: number }
export type Today = {
  toPrepare: number; toShip: number; toPickUp: number; urgent: number; returns: number; messages: number; reviews: number
  low: { sku: string; name: string; left: number; waiting: number }[]
  notices: { id: number; kind: string; detail: string | null; created_at: number }[]
  sales?: Sales; guide?: { answers: number; spent: number } | null; limit?: number; email: boolean; open: boolean
}
export const TeamContext = createContext<{ me: Self; today: Today | null; problem: string | null; refresh: () => Promise<void> } | null>(null)
export function useTeamContext() {
  const value = useContext(TeamContext)
  if (!value) throw new Error('outside of the team panel')
  return value
}
