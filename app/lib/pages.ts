import type { MetaDescriptor } from 'react-router'
import { PAGE_WORDS } from '../../content/pages'
import type { Language } from '../../content/names'
import { plainMeta } from './meta'
import { useShop } from './shop'
import { store } from './browser'

export const usePages = () => PAGE_WORDS[useShop().language]
export const pageMetaOf = (language: Language, path: string, key: string): MetaDescriptor[] => plainMeta(language, path, PAGE_WORDS[language].meta[key]!)

/** Where to go on after signing in. Kept in this tab, because the address of an order holds its secret. */
const KEY = 'solvane-return'
export const comeBack = () => store('sessionStorage').set(KEY, `${window.location.pathname}${window.location.hash}`)
export function takeReturn(otherwise: string) {
  const path = store('sessionStorage').get(KEY)
  store('sessionStorage').remove(KEY)
  return path && /^\/(en|fr|staff)\//.test(path) ? path : otherwise
}
