import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { WORDS } from '../../content/ui'
import { isLanguage } from '../../shared/paths'
import { CartDrawer } from '../features/cart/drawer'
import { useCart } from '../lib/cart'
import { langOf } from '../lib/meta'
import { ShopContext } from '../lib/shop'

export default function LanguageLayout() {
  const params = useParams()
  const language = langOf(params)
  const words = WORDS[language]
  const location = useLocation()
  const navigate = useNavigate()
  const lines = useCart()
  const [cartOpen, setCartOpen] = useState(false)
  const [spoken, setSpoken] = useState('')
  const say = useCallback((text: string) => { setSpoken(''); setTimeout(() => setSpoken(text), 60) }, [])
  const openCart = useCallback(() => setCartOpen(true), [])
  const shop = useMemo(() => ({ language, words, openCart, say }), [language, words, openCart, say])

  useEffect(() => {
    if (!isLanguage(params.lang)) void navigate('/en', { replace: true })
  }, [params.lang, navigate])
  useEffect(() => { document.documentElement.dataset.ready = 'yes' }, [])

  const other = language === 'fr' ? 'en' : 'fr'
  const rest = location.pathname.replace(/^\/(en|fr)(?=\/|$)/, '').replace(/\/$/, '')
  const count = lines.reduce((sum, l) => sum + l.qty, 0)
  return (
    <ShopContext value={shop}>
      <a className="skip" href="#content">{words.skip}</a>
      <header className="top">
        <Link className="wordmark" to={`/${language}`} aria-label={`Solvane, ${words.menu.home}`}><Mark />Solvane</Link>
        <nav aria-label={words.menu.label}>
          <Link to={`/${language}?type=sunglasses#wall`}>{words.menu.sunglasses}</Link>
          <Link to={`/${language}?type=goggles#wall`}>{words.menu.goggles}</Link>
          <NavLink to={`/${language}/guide`}>{words.menu.guide}</NavLink>
        </nav>
        <div className="top-tools">
          {/* A full page load, so the language of the document and every text change together. The order link keeps its secret part. */}
          <a href={`/${other}${rest}`} hrefLang={other} lang={other} aria-label={`${other.toUpperCase()}, ${words.switchLanguage}`}
            onClick={(e) => { e.preventDefault(); window.location.assign(`/${other}${rest}${location.search}${window.location.hash}`) }}>{other.toUpperCase()}</a>
          <button type="button" className="cart-button" onClick={openCart} aria-haspopup="dialog">{words.cart.title} <b>{count}</b></button>
        </div>
      </header>
      <Outlet />
      <footer className="foot">
        <p><strong>{words.honest}</strong></p>
        <nav aria-label="Solvane">
          <Link to={`/${language}`}>{words.menu.home}</Link>
          <Link to={`/${language}/about`}>{words.menu.about}</Link>
          <Link to={`/${language}/privacy`}>{words.menu.privacy}</Link>
        </nav>
      </footer>
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} note={spoken} />
      {/* While the cart is open, everything outside of it is silent for screen readers. The cart then speaks itself. */}
      <p className="hidden" role="status">{cartOpen ? '' : spoken}</p>
    </ShopContext>
  )
}

const Mark = () => <svg viewBox="0 0 40 24" aria-hidden="true"><path d="M2 3h36v18H2z" /><path className="mark-lens" d="M8 9.500c0-1 .8-1.700 1.800-1.700h6.400c1 0 1.800.7 1.800 1.700 0 4-1.800 6.700-5 6.700s-5-2.700-5-6.700Zm14 0c0-1 .8-1.700 1.800-1.700h6.400c1 0 1.800.7 1.800 1.700 0 4-1.800 6.700-5 6.700s-5-2.700-5-6.700Z" /></svg>
