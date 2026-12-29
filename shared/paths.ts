import shop from '../config/shop.json'
import type { Language } from '../content/names'
import { PRODUCTS } from './catalogue'

export const LANGUAGES = shop.languages as Language[]
export const isLanguage = (text: string | undefined): text is Language => LANGUAGES.includes(text as Language)

const PAGES = ['guide', 'about', 'privacy', 'checkout', 'order', 'lost']
/** Pages that search engines should not list. */
export const HIDDEN = ['checkout', 'order', 'lost']

export const pathsOf = (language: Language) => [
  `/${language}`, ...PRODUCTS.map((p) => `/${language}/products/${p.id}`), ...PAGES.map((p) => `/${language}/${p}`),
]
export const productPaths = () => ['/', ...LANGUAGES.flatMap(pathsOf)]
