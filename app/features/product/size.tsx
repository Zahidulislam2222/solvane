import { useId, useState, type CSSProperties } from 'react'
import photos from '../../../catalogue/photos.generated.json'
import { sizeOf, type Product, type Selection } from '../../../shared/catalogue'
import { useShop } from '../../lib/shop'
import { Photo } from './photo'

const LOW = 90
const HIGH = 220

/** Frame width first and large, because it decides whether a pair fits. Then a comparison with a pair the visitor owns. */
export function SizeView({ product, skus, title: Title }: { product: Product; skus: Selection; title: 'h2' | 'h3' }) {
  const { words } = useShop()
  const t = words.product
  const size = sizeOf(product.id)
  const [typed, setTyped] = useState('')
  const id = useId()
  const own = Number(typed.replace(',', '.'))
  const valid = typed.trim() !== '' && own >= LOW && own <= HIGH
  const difference = Math.round((size.frameWidth - own) * 10) / 10
  const largest = Math.max(size.frameWidth, valid ? own : 0)
  // Where the edges of the frame are in the front photo. Unknown for products added in the panel: then no line is drawn.
  const span = (photos.span as Record<string, number[]>)[product.id]
  const [from, to] = span ?? [0, 1]
  const share = (mm: number) => ({ '--share': mm / largest } as CSSProperties)

  return (
    <section className="size" aria-labelledby={`${id}-title`}>
      <Title className="section-title" id={`${id}-title`}>{t.size}</Title>
      <div className={`size-drawing${span ? '' : ' is-plain'}`} style={{ '--from': from, '--to': to } as CSSProperties}>
        {span && <Photo skus={skus} angle="front" alt="" sizes="(min-width: 64rem) 30vw, 90vw" />}
        <p className="size-main">{span && <span className="size-line" aria-hidden="true" />}<strong>{size.frameWidth}</strong> {t.mm}<span className="size-word">{t.frameWidth}</span></p>
      </div>
      <dl className="size-list">
        <div><dt>{t.lensWidth}</dt><dd>{size.lensWidth} {t.mm}</dd></div>
        <div><dt>{t.lensHeight}</dt><dd>{size.lensHeight} {t.mm}</dd></div>
        {size.bridge > 0 && <div><dt>{t.bridge}</dt><dd>{size.bridge} {t.mm}</dd></div>}
        {size.temple > 0 && <div><dt>{t.temple}</dt><dd>{size.temple} {t.mm}</dd></div>}
      </dl>
      <div className="compare" role="group" aria-labelledby={`${id}-compare`}>
        <p className="compare-title" id={`${id}-compare`}>{t.compare}</p>
        <p id={`${id}-how`}>{t.compareHow}</p>
        <label htmlFor={`${id}-own`}>{t.compareLabel}</label>
        <input id={`${id}-own`} inputMode="decimal" autoComplete="off" maxLength={5} value={typed} aria-describedby={`${id}-how`}
          aria-invalid={typed.trim() !== '' && !valid && typed.trim().length > 2} onChange={(e) => setTyped(e.target.value)} />
        <div role="status">
          {typed.trim().length > 2 && !valid && <p>{t.compareRange(LOW, HIGH)}</p>}
          {valid && (
            <>
              <div className="bars" aria-hidden="true">
                <span style={share(size.frameWidth)}>{size.frameWidth} {t.mm}</span>
                <span className="is-yours" style={share(own)}>{t.yours}, {typed} {t.mm}</span>
              </div>
              <p><strong>{Math.abs(difference) <= 2 ? t.same : difference < 0 ? t.narrower(-difference) : t.wider(difference)}</strong>
                {Math.abs(difference) > 6 ? ` ${t.farOff}` : ''}</p>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
