import shop from '../config/shop.json'
import type { Language } from '../content/names'
import { PRODUCTS } from './catalogue'

export const LANGUAGES = shop.languages as Language[]
export const isLanguage = (text: string | undefined): text is Language => LANGUAGES.includes(text as Language)

const PAGES = ['guide', 'about', 'privacy', 'help', 'terms', 'checkout', 'order', 'sign-in', 'sign-up', 'forgot', 'new-password', 'confirm', 'account', 'saved', 'messages', 'lost']
/** Pages that search engines should not list. */
export const HIDDEN = ['checkout', 'order', 'forgot', 'new-password', 'confirm', 'account', 'saved', 'messages', 'lost']
/** One page for every product that was added in the panel. The Worker serves it at their addresses. */
export const OWN_PAGE = 'own'
/** The team's pages, English only and never in a search engine. */
export const TEAM_PAGES = ['', '/orders', '/order', '/returns', '/stock', '/messages', '/message', '/reviews', '/customers', '/customer', '/products', '/product', '/offers', '/settings', '/people', '/reports', '/activity', '/me']

export const pathsOf = (language: Language) => [
  `/${language}`, ...PRODUCTS.map((p) => `/${language}/products/${p.id}`), `/${language}/products/${OWN_PAGE}`, ...PAGES.map((p) => `/${language}/${p}`),
]
export const productPaths = () => ['/', ...LANGUAGES.flatMap(pathsOf), ...TEAM_PAGES.map((p) => `/staff${p}`)]
