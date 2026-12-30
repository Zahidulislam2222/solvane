import { describe, expect, it } from 'vitest'
import { aboutOf, settingsChange, whoOf } from '../../app/team/words'
import { STANDARD_RULES } from '../../shared/live'

const entry = (action: string, subject: string, detail = '') => ({ who: 'Olive', action, subject, detail })
const ID = '427f33fb-a912-42e3-9aff-53193ff0ad25'

describe('the activity list speaks plainly', () => {
  it('never shows an internal number or word', () => {
    expect(aboutOf(entry('review-shown', ID, 'Brant')).text).toBe('Brant')
    expect(aboutOf(entry('review-shown', ID)).text).toBe('')
    expect(aboutOf(entry('message-answered', ID))).toEqual({ text: 'Open the message', link: `/staff/message?id=${ID}` })
    expect(aboutOf(entry('person-changed', 'Wanda', 'two-step-off')).text).toBe('Wanda: two-step sign-in off')
    expect(whoOf({ ...entry('person-invited', 'Olive', 'owner'), who: 'tools/first-owner' })).toBe('First setup')
  })
  it('names orders, money and parts', () => {
    expect(aboutOf(entry('refund', 'SV-98BRBAWH', '97.24'))).toEqual({ text: 'SV-98BRBAWH: $97.24', link: '/staff/orders?search=SV-98BRBAWH' })
    expect(aboutOf(entry('stock-changed', 'tern-gold', '+4 Delivery arrived')).text).toBe('Tern (Gold, green): +4 Delivery arrived')
    expect(aboutOf(entry('stock-changed', 'x-gone-amber', '+4 Delivery arrived')).text).toBe('An added product: +4 Delivery arrived')
  })
  it('says which settings were changed', () => {
    const next = { ...STANDARD_RULES, reviews: false, returnDays: 21, delivery: { ...STANDARD_RULES.delivery, freeFrom: 50_000 } }
    expect(settingsChange(STANDARD_RULES, next)).toBe('reviews off, free delivery from $500.00, days for returns 21')
    expect(settingsChange(STANDARD_RULES, STANDARD_RULES)).toBe('saved without a change')
    const all = { ...next, open: false, staffRefunds: false, twoStepForTeam: true, lowStock: 9, pickup: { en: 'a', fr: 'b' }, closedNote: { en: 'a', fr: 'b' }, banner: { on: true, text: { en: 'a', fr: 'b' } } }
    const text = settingsChange(STANDARD_RULES, all)
    expect(text.length).toBeLessThanOrEqual(120)
    expect(text).toMatch(/^orders off, .*, [^,]+ and \d more$/)
  })
})
