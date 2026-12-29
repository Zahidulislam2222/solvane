import type { Language } from '../../content/names'

const locale = (l: Language) => (l === 'fr' ? 'fr-CA' : 'en-CA')
export const day = (l: Language, at: number) => new Intl.DateTimeFormat(locale(l), { dateStyle: 'long' }).format(at)
export const moment = (l: Language, at: number) => new Intl.DateTimeFormat(locale(l), { dateStyle: 'medium', timeStyle: 'short' }).format(at)
