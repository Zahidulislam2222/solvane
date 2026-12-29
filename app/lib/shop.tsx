import { createContext, useContext } from 'react'
import type { Language } from '../../content/names'
import type { Words } from '../../content/ui'

export type Shop = { language: Language; words: Words; openCart: () => void; say: (text: string) => void; version: number }
export const ShopContext = createContext<Shop | null>(null)
export function useShop() {
  const shop = useContext(ShopContext)
  if (!shop) throw new Error('useShop outside of the language layout')
  return shop
}
