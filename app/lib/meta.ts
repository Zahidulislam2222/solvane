import type { MetaDescriptor } from 'react-router'
import type { Language } from '../../content/names'
import { WORDS } from '../../content/ui'
import { namesOf } from '../../shared/naming'
import { HIDDEN, LANGUAGES } from '../../shared/paths'

declare const __SITE_URL__: string
type Page = 'home' | 'guide' | 'about' | 'checkout' | 'order' | 'lost' | 'own'

export function pageMeta(language: Language, path: string, page: Page | { product: string }): MetaDescriptor[] {
  const words = WORDS[language].meta
  const [title, description] = typeof page === 'string'
    ? words[page] as [string, string]
    : [words.product(namesOf(language, page.product).name, namesOf(language, page.product).kind), namesOf(language, page.product).line]
  return build(language, path, title!, description!, typeof page === 'string' && HIDDEN.includes(page))
}
/** For pages that bring their own words. */
export const plainMeta = (language: Language, path: string, [title, description]: [string, string]) =>
  build(language, path, title, description, HIDDEN.includes(path.slice(1)))

function build(language: Language, path: string, title: string, description: string, hidden: boolean): MetaDescriptor[] {
  const at = (l: Language) => `${__SITE_URL__}/${l}${path}`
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
