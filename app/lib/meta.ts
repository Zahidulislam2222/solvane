import type { MetaDescriptor } from 'react-router'
import type { Language } from '../../content/names'
import { NAMES } from '../../content/names'
import { WORDS } from '../../content/ui'
import type { ProductId } from '../../shared/catalogue'
import { HIDDEN, LANGUAGES } from '../../shared/paths'

declare const __SITE_URL__: string
type Page = 'home' | 'guide' | 'about' | 'privacy' | 'checkout' | 'order' | 'lost'

export function pageMeta(language: Language, path: string, page: Page | { product: ProductId }): MetaDescriptor[] {
  const words = WORDS[language].meta
  const [title, description] = typeof page === 'string'
    ? words[page] as [string, string]
    : [words.product(NAMES[language].product[page.product].name, NAMES[language].product[page.product].kind), NAMES[language].product[page.product].line]
  const at = (l: Language) => `${__SITE_URL__}/${l}${path}`
  const hidden = typeof page === 'string' && HIDDEN.includes(page)
  return [
    { title }, { name: 'description', content: description },
    ...(hidden ? [{ name: 'robots', content: 'noindex' }] : [
      { tagName: 'link', rel: 'canonical', href: at(language) },
      ...LANGUAGES.map((l) => ({ tagName: 'link', rel: 'alternate', hrefLang: l, href: at(l) })),
      { tagName: 'link', rel: 'alternate', hrefLang: 'x-default', href: at('en') },
      { property: 'og:title', content: title }, { property: 'og:description', content: description },
      { property: 'og:image', content: `${__SITE_URL__}/share.png` }, { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ]),
  ]
}

export const langOf = (params: { lang?: string }): Language => (params.lang === 'fr' ? 'fr' : 'en')
