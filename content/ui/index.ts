import type { Language } from '../names'
import { en, type Words } from './en'
import { fr } from './fr'

export const WORDS: Record<Language, Words> = { en, fr }
export type { Words }
