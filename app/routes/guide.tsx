import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import service from '../../config/service.json'
import site from '../../config/site.json'
import { NAMES } from '../../content/names'
import { defaultSelection, productById, sizeOf, type Product, type Selection } from '../../shared/catalogue'
import { recommend, type GuideAnswers, type GuideResult } from '../../shared/guide'
import { choiceName, money } from '../../shared/naming'
import { unitPrice } from '../../shared/pricing'
import { Photo } from '../features/product/photo'
import { selectionQuery } from '../features/product/selection'
import { ApiError, api, useShopInfo } from '../lib/api'
import { langOf, pageMeta } from '../lib/meta'
import { useShop } from '../lib/shop'
import type { Route } from './+types/guide'

export const meta = ({ params }: Route.MetaArgs) => pageMeta(langOf(params), '/guide', 'guide')

export default function Guide() {
  const { words } = useShop()
  const t = words.guide
  const f = words.filter
  const [answers, setAnswers] = useState<GuideAnswers>({ use: 'everyday', light: 'any', width: 'unknown', overGlasses: false })
  const [results, setResults] = useState<GuideResult[] | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const fits = results?.filter((r) => !r.close) ?? []
  const near = results?.filter((r) => r.close) ?? []
  // Without a key on the server there is no AI, and no box that could only fail.
  const info = useShopInfo(true)
  const type = answers.use === 'snow' ? 'goggles' : 'sunglasses'
  const ask = <K extends keyof GuideAnswers>(key: K, legend: string, options: [GuideAnswers[K], string][]) => (
    <fieldset><legend>{legend}</legend>
      {options.map(([value, text]) => (
        <label className="option" key={String(value)}><input type="radio" name={key} checked={answers[key] === value}
          onChange={() => { setAnswers({ ...answers, [key]: value }); setResults(null) }} /><span className="option-name">{text}</span></label>
      ))}
    </fieldset>
  )
  return (
    <main id="content" className="page guide">
      <h1>{t.title}</h1><p className="lead">{t.lead}</p>
      <form className="questions" onSubmit={(e) => { e.preventDefault(); setResults(recommend(answers)); requestAnimationFrame(() => title.current?.focus()) }}>
        {ask('use', t.use, [['everyday', t.useEveryday], ['driving', t.useDriving], ['snow', t.useSnow]])}
        {ask('light', t.light, [['bright', f.bright], ['mixed', f.mixed], ['flat', f.flat], ['any', f.lightAny]])}
        {ask('width', t.width, [['narrow', t.narrow(type)], ['medium', t.medium], ['wide', t.wide(type)], ['unknown', t.widthUnknown]])}
        {ask('overGlasses', t.glasses, [[false, t.no], [true, t.yes]])}
        <button className="button">{t.show}</button>
      </form>
      {results && (
        <section className="results" aria-labelledby="results-title">
          <h2 id="results-title" ref={title} tabIndex={-1}>{fits.length ? t.results(fits.length) : t.none}</h2>
          {!fits.length && <p>{t.noneHint}</p>}
          {fits.length > 0 && <ul>{fits.map((r) => <Result key={r.product} product={productById(r.product)!} skus={r.skus} note={t.because(r.reasons.map((x) => t.reason[x]))} />)}</ul>}
          {near.length > 0 && <><h2>{t.close}</h2><ul className="near">{near.map((r) => <Result key={r.product} product={productById(r.product)!} skus={r.skus} note={t.closeNote(sizeOf(r.product).frameWidth)} />)}</ul></>}
        </section>
      )}
      {info?.guide && <AskAi />}
    </main>
  )
}

function Result({ product, skus, note }: { product: Product; skus: Selection; note?: string }) {
  const { language, words } = useShop()
  const names = NAMES[language].product[product.id]
  return (
    <li><Photo skus={skus} alt="" sizes="16rem" />
      <div><h3>{names.name}</h3><p>{names.kind}, {choiceName(language, product.id, skus)}, {money(language, unitPrice(product.id, skus))}</p>
        {note && <p>{note}</p>}
        <p><Link className="button is-quiet" to={`/${language}/products/${product.id}${selectionQuery(product, skus)}`}>{words.guide.look(names.name)}</Link></p></div></li>
  )
}

type Turn = { question: string; answer: string; products: string[]; person: boolean }

function AskAi() {
  const { language, words } = useShop()
  const t = words.guide
  const [text, setText] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState<AbortController | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => () => busy?.abort(), [busy])

  const send = async (event: FormEvent) => {
    event.preventDefault()
    const question = text.trim()
    if (question.length < 2) { setProblem(t.askShort); return }
    const stop = new AbortController()
    setBusy(stop)
    setProblem('')
    try {
      const answer = await api.guide(question, turns.slice(-service.guide.earlierQuestions).map((x) => x.question), language, stop.signal)
      setTurns((all) => [...all, { question, ...answer }])
      setText('')
    } catch (error) {
      if (!stop.signal.aborted) setProblem(error instanceof ApiError && error.code === 'slow-down' ? t.askSlow : t.askOff)
    } finally {
      setBusy(null)
    }
  }
  return (
    <section className="ask" aria-labelledby="ask-title">
      <h2 id="ask-title">{t.ask}</h2><p>{t.askNote}</p>
      <div role="log" aria-label={t.it}>
        {turns.map((turn, i) => (
          <div className="turn" key={i}>
            <p className="turn-question"><span className="quiet">{t.you}</span> {turn.question}</p>
            <p><strong>{t.it}</strong> {turn.answer}</p>
            {turn.person && <p><a href={`mailto:${site.contact}`}>{t.person}: {site.contact}</a></p>}
            {turn.products.length > 0 && <ul className="results-list">{turn.products.map((id) => productById(id)).filter((p) => p !== undefined).map((p) => <Result key={p.id} product={p} skus={defaultSelection(p)} />)}</ul>}
          </div>
        ))}
      </div>
      <form onSubmit={(e) => void send(e)}>
        <label htmlFor="question">{t.askLabel}</label><span id="question-hint" className="quiet">{t.askExample}</span>
        <input id="question" value={text} onChange={(e) => setText(e.target.value)} maxLength={service.guide.questionCharacters} aria-describedby="question-hint question-problem" autoComplete="off" />
        <div className="ask-tools">
          <button className="button" disabled={busy !== null}>{busy ? t.asking : t.askButton}</button>
          {busy && <button type="button" className="button is-quiet" onClick={() => busy.abort()}>{t.stop}</button>}
          {turns.length > 0 && !busy && <button type="button" className="plain" onClick={() => { setTurns([]); setProblem('') }}>{t.restart}</button>}
        </div>
        <p id="question-problem" role="alert" className="problem">{problem}</p>
      </form>
    </section>
  )
}
