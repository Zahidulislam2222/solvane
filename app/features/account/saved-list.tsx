import { Link } from 'react-router'
import { defaultSelection, shownProducts } from '../../../shared/catalogue'
import { money, namesOf } from '../../../shared/naming'
import { useSignedIn } from '../../lib/me'
import { usePages } from '../../lib/pages'
import { toggleSaved, useSaved } from '../../lib/saved'
import { useShop } from '../../lib/shop'
import { Photo } from '../product/photo'

export function SavedList() {
  const { language } = useShop()
  const t = usePages().account.saved
  const signedIn = useSignedIn()
  const saved = useSaved()
  const products = shownProducts().filter((p) => saved.includes(p.id))
  if (!products.length) return <p>{t.none}</p>
  return (
    <ul className="lines">
      {products.map((p) => {
        const names = namesOf(language, p.id)
        return (
          <li key={p.id}><Photo skus={defaultSelection(p)} alt="" sizes="7rem" />
            <div><p className="line-name">{names.name}</p><p className="quiet">{names.kind}, {money(language, p.price)}</p>
              <div className="line-tools"><Link to={`/${language}/products/${p.id}`} aria-label={`${t.open}: ${names.name}`}>{t.open}</Link>
                <button type="button" className="plain" onClick={() => toggleSaved(p.id, signedIn)} aria-label={`${t.remove}: ${names.name}`}>{t.remove}</button></div></div></li>
        )
      })}
    </ul>
  )
}
