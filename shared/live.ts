import shop from '../config/shop.json'
import type { Language } from '../content/names'
import type { LensId } from './catalogue'

/** What the owner can change without a developer. The files in config/ and catalogue/ hold the values the shop starts with. */
export type Text = Record<Language, string>
export type ProductText = Record<Language, { line: string; about: string }>
export type Rules = {
  /** False: people can look, but nobody can order. */
  open: boolean
  closedNote: Text
  banner: { on: boolean; text: Text }
  /** Whole cents, by product id and by part. Only what differs from the catalogue. */
  prices: Record<string, number>
  extras: Record<string, number>
  hidden: string[]
  texts: Record<string, ProductText>
  offer: { on: boolean; price: number }
  delivery: { fees: Record<string, number>; freeFrom: number }
  pickup: Text
  returnDays: number
  lowStock: number
  reviews: boolean
  staffRefunds: boolean
  twoStepForTeam: boolean
}
export const STANDARD_RULES: Rules = {
  open: true, closedNote: { en: '', fr: '' }, banner: { on: false, text: { en: '', fr: '' } },
  prices: {}, extras: {}, hidden: [], texts: {},
  offer: { on: true, price: shop.offer.price },
  delivery: { fees: Object.fromEntries(shop.delivery.zones.map((z) => [z.id, z.fee])), freeFrom: shop.delivery.freeFrom },
  pickup: shop.pickup, returnDays: shop.returnDays, lowStock: shop.lowStock, reviews: true, staffRefunds: true, twoStepForTeam: false,
}
/** What every visitor may know. The rest is the team's business. */
export type PublicRules = Omit<Rules, 'lowStock' | 'staffRefunds' | 'twoStepForTeam'>
export const publicRules = ({ lowStock: _1, staffRefunds: _2, twoStepForTeam: _3, ...rest }: Rules): PublicRules => rest

/** A product the owner added in the panel: photos and facts, no 3D model. */
export type OwnChoice = { sku: string; name: Text; lens: LensId; colour: string; photos: string[] }
export type OwnProduct = {
  id: string
  type: 'sunglasses' | 'goggles'
  shown: boolean
  price: number
  overGlasses: boolean
  uses: ('everyday' | 'driving' | 'snow')[]
  names: Record<Language, { name: string; kind: string; line: string; about: string }>
  size: { frameWidth: number; lensWidth: number; lensHeight: number; bridge: number; temple: number }
  choices: OwnChoice[]
}

export type Live = { rules: PublicRules; own: OwnProduct[] }
export const STANDARD: Live = { rules: STANDARD_RULES, own: [] }
let current: Live = STANDARD
let version = 0
/** Set once for each request on the server, and once the shop has answered in the browser. */
export function setLive(next: Live) { current = next; version++ }
export const live = () => current
export const liveVersion = () => version
