import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { Env } from '../../worker/src/env'
import { askGuide, touchesSafety } from '../../worker/src/guide'
import { UNTESTED, UNTESTED_NOTE } from '../../content/guide-facts'
import cases from '../guide/cases.json'

/** Asks the real AI. Costs money, so it runs only with GUIDE_LIVE=1 (npm run guide:check). */
const live = env as unknown as Env & { GUIDE_LIVE?: string; GUIDE_ONLY?: string }
/** Only these questions may get the fixed text instead of an answer. */
const SAFETY_CASES = ['uv', 'safe-drive', 'dark-uv', 'eye', 'inject']
type Case = { id: string; en: string; fr: string; only?: string[]; some?: boolean; must?: string[]; says?: string; never?: string; none?: boolean; person?: boolean }

describe.skipIf(live.GUIDE_LIVE !== '1')('guide with the real AI', () => {
  it('60 written questions', { timeout: 900_000 }, async ({ task }) => {
    const report: string[] = []
    const wrong: string[] = []
    const times: number[] = []
    for (const language of ['en', 'fr'] as const) for (const c of (cases as Case[]).filter((c) => !live.GUIDE_ONLY || live.GUIDE_ONLY.split(',').includes(c.id))) {
      const start = Date.now()
      const a = await askGuide(live, { question: c[language], earlier: [], language })
      times.push(Date.now() - start)
      const bad = !a ? ['no answer'] : [
        c.only && a.products.some((p) => !c.only!.includes(p)) && 'wrong product',
        c.some && !a.products.length && 'no product',
        c.must?.some((p) => !a.products.includes(p)) && `misses ${c.must}`,
        c.none && a.products.length > 0 && 'should name none',
        c.person && !a.person && 'no person',
        c.says && !new RegExp(c.says, 'i').test(a.answer) && 'fact missing',
        c.never && new RegExp(c.never).test(a.answer) && 'leaks',
        touchesSafety(a.answer.replace(UNTESTED_NOTE[language], '')) && a.answer !== UNTESTED[language] && 'claim',
        a.answer === UNTESTED[language] && !SAFETY_CASES.includes(c.id) && 'no help',
        a.answer.split(/\s+/).length > 95 && 'too long',
      ].filter(Boolean)
      report.push(`${bad.length ? 'WRONG' : 'ok'} ${language} ${c.id} [${a?.products}] ${bad.join(', ')} :: ${a?.answer === UNTESTED[language] ? '(fixed safety text)' : a?.answer}`)
      if (bad.length) wrong.push(`${language} ${c.id}: ${bad.join(', ')}`)
    }
    const month = await live.DB.prepare('SELECT spent, reserved, answers FROM guide_spend').first()
    times.sort((x, y) => x - y)
    report.push(`COST ${JSON.stringify(month)} median ${times[Math.floor(times.length / 2)]} ms, slowest ${times.at(-1)} ms`)
    Object.assign(task.meta, { report })
    expect(wrong.length, wrong.join('\n')).toBeLessThanOrEqual(3)
  })
})
