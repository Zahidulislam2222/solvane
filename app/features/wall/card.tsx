import { memo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { NAMES } from '../../../content/names'
import { FINISHES, LENSES, MODELS, sizeOf, type Product, type Selection } from '../../../shared/catalogue'
import { choiceName, money } from '../../../shared/naming'
import { unitPrice } from '../../../shared/pricing'
import { cart } from '../../lib/cart'
import { savesData } from '../../lib/browser'
import { useShop } from '../../lib/shop'
import { Photo } from '../product/photo'
import { Swatch } from '../product/swatch'
import { warmUp } from '../stage/engine'

export type Opened = { id: string; skus: Selection; from: HTMLElement }

/** A picture frame on the wall. The frame has a back and a front edge; the product rests over the front edge. */
export const Card = memo(function Card({ product, first, empty, big, start, onOpen }: {
  product: Product; first: boolean; empty: boolean; big: boolean; start: Selection; onOpen: (opened: Opened) => void
}) {
  const { language, words, openCart, say } = useShop()
  const navigate = useNavigate()
  const names = NAMES[language].product[product.id]
  const [picked, setPicked] = useState<Selection | null>(null)
  const skus = picked ?? start
  const query = product.builder ? `?lens=${skus[0]}&frame=${skus[1]}&strap=${skus[2]}` : `?colour=${skus[0]}`
  const changed = skus.join() !== (product.builder ? [product.builder.lens[0]!.sku, product.builder.frame[0]!.sku, product.builder.strap[0]!.sku] : [product.choices![0]!.sku]).join()
  const to = `/${language}/products/${product.id}${changed ? query : ''}`
  const warm = () => { if (!savesData()) warmUp(MODELS[product.id].file) }

  return (
    <li className={`card${big ? ' is-big' : ''}${empty ? ' is-empty' : ''}`} data-product={product.id}>
      <Link className="frame" to={to} preventScrollReset aria-label={words.card.open(`${names.name}, ${names.kind}`)}
        onPointerEnter={warm} onFocus={warm} onTouchStart={warm}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
          event.preventDefault()
          onOpen({ id: product.id, skus, from: event.currentTarget.querySelector<HTMLElement>('.photo')! })
          void navigate(to, { preventScrollReset: true, state: { fromWall: true } })
        }}>
        <span className="mat" aria-hidden="true" />
        <span className="shadow" aria-hidden="true" />
        <Photo skus={skus} alt="" sizes={big ? '(min-width: 64rem) 58vw, 92vw' : '(min-width: 64rem) 30vw, (min-width: 40rem) 45vw, 92vw'} eager={first} first={first} />
      </Link>
      <div className="label">
        <h3>{names.name}</h3>
        <p className="label-kind">{names.kind}</p>
        <p className="label-facts"><span>{words.card.width(sizeOf(product.id).frameWidth)}</span>
          <strong>{product.builder ? words.card.from(money(language, product.price)) : money(language, unitPrice(product.id, skus))}</strong></p>
        {product.choices && (
          <div className="label-row">
            <fieldset className="swatches"><legend className="hidden">{words.card.colours(names.name)}</legend>
              {product.choices.map((c) => (
                <label key={c.sku}>
                  <input type="radio" name={`card-${product.id}`} checked={skus[0] === c.sku} onChange={() => setPicked([c.sku])} />
                  <Swatch frame={FINISHES[c.look.frame!]} lens={FINISHES[LENSES[c.lens].finish]} />
                  <span className="hidden">{choiceName(language, product.id, [c.sku])}</span>
                </label>
              ))}
            </fieldset>
            <button type="button" className="quick-add" aria-label={words.card.add(names.name, choiceName(language, product.id, skus))}
              onClick={() => { say(cart.add(product.id, skus) ? words.cart.addedNote(names.name) : words.cart.full); openCart() }}>+</button>
          </div>
        )}
        {product.builder && <p className="label-build">{words.card.build}</p>}
      </div>
    </li>
  )
}, (a, b) => a.product === b.product && a.first === b.first && a.empty === b.empty && a.big === b.big && a.onOpen === b.onOpen && a.start.join() === b.start.join())
