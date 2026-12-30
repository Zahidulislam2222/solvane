import { useEffect, useId, useState, type Ref } from 'react'
import { NAMES } from '../../../content/names'
import shop from '../../../config/shop.json'
import { FINISHES, LENSES, PART_KINDS, resolveSelection, type PartKind, type Product, type Selection } from '../../../shared/catalogue'
import { choiceName, money, namesOf, partName, skuName } from '../../../shared/naming'
import { live } from '../../../shared/live'
import { unitPrice } from '../../../shared/pricing'
import { useShopInfo } from '../../lib/api'
import { cart } from '../../lib/cart'
import { useSignedIn } from '../../lib/me'
import { toggleSaved, useSaved } from '../../lib/saved'
import { useShop } from '../../lib/shop'
import { Stage } from '../stage/stage'
import { Alert } from './alert'
import { Photo, STAGE_SIZES } from './photo'
import { Reviews } from './reviews'
import { selectionQuery, type Missing } from './selection'
import { SizeView } from './size'
import { ChoiceSwatch, Swatch } from './swatch'

/** The whole product: stage, choice, price and facts. Works fully without 3D. */
export function ProductView({ product, skus, missing, onSelect, auto, arrived, flight, placeholder, heading: Heading }: {
  product: Product; skus: Selection; missing: Missing[]; onSelect: (skus: Selection) => void
  auto: boolean; arrived: boolean; flight: Ref<HTMLDivElement>; placeholder: string[]; heading: 'h1' | 'h2'
}) {
  const { language, words, openCart, say } = useShop()
  const t = words.product
  const names = namesOf(language, product.id)
  const info = useShopInfo(true)
  const isSaved = useSaved().includes(product.id)
  const signedIn = useSignedIn()
  const [shared, setShared] = useState<'' | 'yes' | 'no'>('')
  const [priceNote, setPriceNote] = useState('')
  const [added, setAdded] = useState(false)
  const id = useId()
  const Section = Heading === 'h1' ? 'h2' : 'h3'
  const price = unitPrice(product.id, skus)
  const lens = LENSES[resolveSelection(product, skus)!.lens]
  const left = (sku: string) => info?.stock[sku] ?? Infinity
  const out = skus.filter((s) => left(s) === 0)
  const fewest = Math.min(...skus.map(left))
  // A part that the link named wrongly has to be chosen again before the goggle can be bought.
  const open = missing.length > 0
  const checkedSku = (index: number) => (missing.some((m) => m.index === index) ? '' : skus[index]!)

  useEffect(() => {
    if (!added) return
    const wait = setTimeout(() => setAdded(false), 2500)
    return () => clearTimeout(wait)
  }, [added])
  // As soon as the visitor reaches for the parts, their pictures are fetched. The next click then changes the picture at once.
  const [reached, setReached] = useState(false)
  const reach = () => setReached(true)

  const pick = (index: number, sku: string) => {
    const next = skus.map((s, i) => (i === index ? sku : s))
    onSelect(next.map((s, i) => (i === index ? s : missing.find((m) => m.index === i)?.sku ?? s)))
    setAdded(false)
    const now = unitPrice(product.id, next)
    if (now !== price) setPriceNote(t.newPrice(money(language, now)))
  }
  const share = async () => {
    const address = `${window.location.origin}/${language}/products/${product.id}${selectionQuery(product, skus)}`
    await navigator.clipboard.writeText(address).then(() => setShared('yes'), () => setShared('no'))
  }

  return (
    <article className="product">
      <div className="product-top">
        <Stage product={product} skus={skus} auto={auto} arrived={arrived} flight={flight} placeholder={placeholder} />

        <div className="product-side">
          <header>
            <Heading className="product-name" id={`${id}-name`}>{names.name}</Heading>
            <p className="product-kind">{names.kind}</p>
            <p className="product-line">{names.line}</p>
          </header>

          {missing.length > 0 && <div className="notice" role="alert"><p>{t.gone} <strong>{missing.map((m) => m.sku).join(', ')}</strong></p><p>{t.goneNote}</p></div>}

          {product.choices ? (
            <fieldset className="options">
              <legend>{t.colour}</legend>
              {product.choices.map((c) => (
                <Option key={c.sku} name={`${id}-colour`} checked={checkedSku(0) === c.sku} onChange={() => pick(0, c.sku)} gone={left(c.sku) === 0}
                  label={choiceName(language, product.id, [c.sku])} swatch={<ChoiceSwatch choice={c} />} />
              ))}
            </fieldset>
          ) : (
            <section aria-labelledby={`${id}-build`} className="builder"
              onPointerEnter={reach} onFocus={reach} onTouchStart={reach}>
              <Section className="section-title" id={`${id}-build`}>{t.build}</Section>
              {PART_KINDS.map((kind, i) => (
                <PartGroup key={kind} product={product} kind={kind} name={`${id}-${kind}`} value={checkedSku(i)} left={left} onPick={(sku) => pick(i, sku)} />
              ))}
            </section>
          )}

          <div className="buy">
            <div className="buy-price">
              <strong>{money(language, price)}</strong> <span className="buy-tax">{t.tax}</span>
              <span className="buy-choice">{product.builder ? skus.map((s, i) => partName(language, PART_KINDS[i]!, s, product.id)).join(', ') : choiceName(language, product.id, skus)}</span>
            </div>
            <button type="button" className="button buy-button" disabled={out.length > 0 || open}
              onClick={() => { const ok = cart.add(product.id, skus); setAdded(ok); say(ok ? words.cart.addedNote(names.name) : words.cart.full); openCart() }}>
              {out.length ? t.soldOut : added ? t.added : t.add}
            </button>
            {!live().rules.open && <p className="buy-note">{live().rules.closedNote[language] || words.closed}</p>}
            {out.length > 0 && <p className="buy-note" role="status">{t.soldOutChoice(out.map((s) => skuName(language, s)).join(', '))}</p>}
            {!out.length && fewest <= shop.stockNote && <p className="buy-note">{t.few(fewest)}</p>}
          </div>
          {out.length === 1 && info?.email && <Alert key={out[0]} sku={out[0]!} />}
          <p className="hidden" aria-live="polite">{priceNote}</p>
          <p className="share"><button type="button" className="plain save" aria-pressed={isSaved} onClick={() => toggleSaved(product.id, signedIn)}><HeartIcon />{isSaved ? t.saved : t.save}</button></p>
          {product.builder && (
            <p className="share"><button type="button" className="plain" onClick={() => void share()}>{t.share}</button>
              <span role="status">{shared === 'yes' ? t.shared : shared === 'no' ? t.shareFailed : ''}</span></p>
          )}
          <p className="honest">{words.honest}</p>
          {reached && <div className="early" aria-hidden="true">{PART_KINDS.flatMap((k) => product.builder![k].map((p) => p.sku)).map((sku) => <Photo key={sku} skus={[sku]} alt="" sizes={STAGE_SIZES} eager />)}</div>}
        </div>
      </div>

      <div className="product-facts">
        <SizeView product={product} skus={skus} title={Section} />
        <section>
          <Section className="section-title">{t.lens}</Section>
          <dl className="facts">
            <div><dt>{NAMES[language].lens[resolveSelection(product, skus)!.lens].name}</dt>
              <dd><strong>{t.category(lens.category)}</strong>, {t.categoryText[lens.category]}<br />{t.through(lens.lightPercent)}</dd></div>
            <div><dt>{t.uv}</dt><dd>{t.uvText}</dd></div>
            <div><dt>{t.glasses}</dt><dd>{product.overGlasses ? t.glassesYes : t.glassesNo}</dd></div>
          </dl>
        </section>
        <Reviews product={product.id} title={Section} />
        <section className="about-product"><p>{names.about}</p><p className="quiet">{t.illustrative}</p></section>
      </div>
    </article>
  )
}

const HeartIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.500S3.500 15.600 3.500 9.300A4.700 4.700 0 0 1 12 6.500a4.700 4.700 0 0 1 8.500 2.800c0 6.300-8.500 11.200-8.500 11.200Z" /></svg>

function PartGroup({ product, kind, name, value, left, onPick }: {
  product: Product; kind: PartKind; name: string; value: string; left: (sku: string) => number; onPick: (sku: string) => void
}) {
  const { language, words } = useShop()
  return (
    <fieldset className="options">
      <legend>{NAMES[language].part[kind]}</legend>
      {product.builder![kind].map((p) => {
        const finish = FINISHES['lens' in p ? LENSES[p.lens].finish : p.finish]
        return (
          <Option key={p.sku} name={name} checked={value === p.sku} onChange={() => onPick(p.sku)} gone={left(p.sku) === 0}
            label={partName(language, kind, p.sku, product.id)} swatch={<Swatch frame={finish} />}
            note={p.extra ? words.product.extra(money(language, p.extra)) : words.product.included} />
        )
      })}
    </fieldset>
  )
}

function Option({ name, checked, onChange, gone, label, note, swatch }: {
  name: string; checked: boolean; onChange: () => void; gone: boolean; label: string; note?: string; swatch: React.ReactNode
}) {
  const { words } = useShop()
  return (
    <label className={`option${gone ? ' is-gone' : ''}`}>
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      {swatch}<span className="option-name">{label}</span>
      <span className="option-note">{gone ? words.product.soldOut : note}</span>
    </label>
  )
}
