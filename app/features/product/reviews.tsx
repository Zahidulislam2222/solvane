import { useEffect, useState } from 'react'
import { api, type ReviewList } from '../../lib/api'
import { useShop } from '../../lib/shop'

/** Reviews from finished orders. Without any, nothing is shown: an empty box helps nobody. */
export function Reviews({ product, title: Title }: { product: string; title: 'h2' | 'h3' }) {
  const { language, words } = useShop()
  const t = words.product
  const [list, setList] = useState<ReviewList | null>(null)
  useEffect(() => {
    let here = true
    api.reviews(product).then((r) => { if (here) setList(r) }, () => undefined)
    return () => { here = false }
  }, [product])
  if (!list?.count) return null
  const average = (Math.round(list.average * 10) / 10).toLocaleString(language === 'fr' ? 'fr-CA' : 'en-CA')
  return (
    <section className="reviews"><Title className="section-title">{t.reviews}</Title>
      <p><strong>{t.stars(average)}</strong>, {t.reviewCount(list.count)}</p>
      <ul>
        {list.reviews.map((r, i) => (
          <li key={i}><p><Stars n={r.stars} label={t.stars(String(r.stars))} /> <strong>{r.name}</strong></p><p lang={r.language}>{r.text}</p>
            {r.answer && <p className="review-answer"><strong>{t.answer}</strong> {r.answer}</p>}</li>
        ))}
      </ul>
    </section>
  )
}
const Stars = ({ n, label }: { n: number; label: string }) => <span className="stars" role="img" aria-label={label}>{'★'.repeat(n)}<i>{'★'.repeat(5 - n)}</i></span>
