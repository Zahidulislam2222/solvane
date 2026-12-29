import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { productById, type Product } from '../../shared/catalogue'
import { live } from '../../shared/live'
import { money, productName } from '../../shared/naming'
import { flyBack, flyOut } from '../features/product/flight'
import { readSelection, selectionQuery } from '../features/product/selection'
import { ProductView } from '../features/product/view'
import { Card, type Opened } from '../features/wall/card'
import { applyFilters, readFilters, selectionFor, type Filters } from '../features/wall/filters'
import { FilterBar } from '../features/wall/filter-bar'
import { OWN_PAGE } from '../../shared/paths'
import { useQuery } from '../lib/browser'
import { useShop } from '../lib/shop'

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect
type Flight = { product: Product; from: HTMLElement; pictures: string[]; phase: 'out' | 'open' | 'back' }

/** The wall, and the product that came off it. One screen, two addresses. */
/** Only once: a second start would let the picture fly back twice. */
const goingBack = (f: Flight | null) => (f && f.phase !== 'back' ? { ...f, phase: 'back' as const } : f)

export default function Shop() {
  const { language, words, version } = useShop()
  const params = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [query, setQuery] = useQuery()
  const [flight, setFlight] = useState<Flight | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const picture = useRef<HTMLDivElement>(null)
  const wallQuery = useRef('')
  const closing = useRef(false)

  const product = params.id ? productById(params.id) : undefined
  // Opened by its address: a normal page. Opened from the wall: a dialog over it.
  const asPage = Boolean(product) && !flight
  const shown = flight?.product ?? product
  // A picked part shows at once. The address follows a moment later and then takes over.
  const [picked, setPicked] = useState<{ search: string; turn: number } | null>(null)
  const turn = useRef(0)
  const arrivedTurn = (location.state as { turn?: number } | null)?.turn
  // Picked twice in quick succession, the address of the first pick can arrive after the second one. It must not undo it.
  useEffect(() => setPicked((p) => (p && arrivedTurn !== undefined && arrivedTurn < p.turn ? p : null)), [location.key, arrivedTurn])
  const { skus, missing } = shown && product ? readSelection(shown, picked === null ? query : new URLSearchParams(picked.search)) : { skus: null, missing: [] }
  const lastSkus = useRef<string[] | null>(null)
  if (skus && !flight?.phase.startsWith('back')) lastSkus.current = skus

  // React to the click itself, not to the finished navigation: the first movement comes in the next frame.
  const open = useCallback((opened: Opened) => {
    wallQuery.current = window.location.search
    lastSkus.current = opened.skus
    closing.current = false
    const pictures = [...opened.from.querySelectorAll('img')].map((i) => i.currentSrc).filter(Boolean)
    setFlight({ product: productById(opened.id)!, from: opened.from, pictures, phase: 'out' })
  }, [])

  const phase = flight?.phase
  useBrowserLayoutEffect(() => {
    if (phase !== 'out' || !dialog.current || !flight) return
    dialog.current.showModal()
    dialog.current.scrollTop = 0
    void flyOut(picture.current!, flight.from).then(() => setFlight((f) => (f?.phase === 'out' ? { ...f, phase: 'open' } : f)))
  }, [phase])

  // Back, Escape or "Close" all end up here: the address no longer names the product.
  const routeId = params.id
  const wasOnProduct = useRef(false)
  useEffect(() => {
    if (routeId) { wasOnProduct.current = true; return }
    if (wasOnProduct.current) {
      wasOnProduct.current = false
      setFlight(goingBack)
    }
  }, [routeId])
  // "Back" can come so early that this page never saw the product's address. The browser itself always knows.
  const flying = Boolean(flight)
  useEffect(() => {
    if (!flying) return
    const back = () => { if (!window.location.pathname.includes('/products/')) setFlight(goingBack) }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [flying])
  useEffect(() => {
    if (phase !== 'back' || !flight) return
    const { from } = flight
    const wall = from.isConnected ? from : null
    dialog.current?.classList.add('is-closing')
    void flyBack(picture.current!, wall).then(() => {
      dialog.current?.close()
      setFlight(null)
      wall?.closest<HTMLElement>('a')?.focus({ preventScroll: true })
    })
  }, [phase, flight])

  const close = () => {
    // A second press must not go back twice and leave the shop.
    if (closing.current) return
    closing.current = true
    // Closed so quickly that the address had not changed yet.
    if (!routeId) setFlight(goingBack)
    if ((location.state as { fromWall?: boolean } | null)?.fromWall) void navigate(-1)
    else void navigate(`/${language}${wallQuery.current}`, { preventScrollReset: true })
  }
  const select = (next: string[]) => {
    if (!shown) return
    const search = selectionQuery(shown, next)
    // Counted by the clock, so it goes on after a reload, when the browser still knows the older ones.
    turn.current = Math.max(turn.current + 1, Date.now())
    setPicked({ search, turn: turn.current })
    void navigate(`/${language}/products/${shown.id}${search}`, { replace: true, preventScrollReset: true, state: { ...(location.state as object | null), turn: turn.current } })
  }

  // A product from the panel is known only after the server has answered. Its finished page says "Getting the product".
  const added = params.id?.startsWith('x-') || params.id === OWN_PAGE
  const name = added && product ? productName(language, product.id) : null
  useEffect(() => { if (name) document.title = `${name}, Solvane` }, [name])
  if (params.id && !product) {
    if (added && !version) return <main className="page narrow" id="content"><h1>{words.product.loading}</h1></main>
    return (
      <main className="page narrow" id="content"><h1>{words.lost.title}</h1><p>{words.lost.text}</p>
        <p><Link className="button" to={`/${language}`}>{words.lost.action}</Link></p></main>
    )
  }

  const filters = readFilters(asPage || flight ? new URLSearchParams(wallQuery.current) : query)
  const setFilters = (f: Filters) => {
    const next = Object.entries(f).filter(([, v]) => v).map(([k, v]): [string, string] => [k, v === true ? '1' : String(v)])
    setQuery(next, { replace: true, preventScrollReset: true })
  }
  const products = applyFilters(filters).filter((p) => !(asPage && p.id === product!.id))
  const filtered = Boolean(filters.light || filters.type || filters.width || filters.glasses)
  const view = shown && (skus ?? lastSkus.current)

  return (
    <>
      <main id="content" className={flight ? 'wall-page is-behind' : 'wall-page'}>
        {asPage && view && (
          <div className="product-page">
            <p className="back"><Link to={`/${language}`}>{words.product.close}</Link></p>
            <ProductView key={shown.id} product={shown} skus={view} missing={missing} onSelect={select} auto={false} arrived flight={null} placeholder={[]} heading="h1" />
          </div>
        )}
        {!asPage && (
          <div className="intro">
            <h1>{words.home.title}</h1>
            <p>{words.home.lead}</p>
          </div>
        )}
        <section id="wall" className="wall" aria-labelledby="wall-title">
          <div className="wall-head">
            <h2 id="wall-title">{asPage ? words.product.more : words.home.wall}</h2>
            {!asPage && <FilterBar filters={filters} onChange={setFilters} count={products.length} />}
          </div>
          {products.length ? (
            <ul className={`frames${filtered || asPage ? ' is-even' : ''}`}>
              {products.map((p, i) => (
                <Card key={`${p.id}-${filters.light}`} product={p} first={!asPage && i < 3} big={!filtered && !asPage && p.id === 'fulmar'} empty={flight?.product.id === p.id}
                  start={selectionFor(p, filters.light)} onOpen={open} />
              ))}
            </ul>
          ) : (
            <div className="nothing"><p>{words.filter.none}</p>
              <button type="button" className="button is-quiet" onClick={() => setFilters({ light: '', type: '', width: '', glasses: false })}>{words.filter.clear}</button></div>
          )}
          {live().rules.offer.on && <p className="offer"><strong>{words.home.offer(money(language, live().rules.offer.price))}</strong> {words.home.offerNote}</p>}
        </section>
      </main>

      {flight && view && (
        <dialog ref={dialog} className="opened" aria-label={productName(language, flight.product.id)} data-phase={flight.phase}
          onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); close() } }}>
          <button type="button" className="close" onClick={close}><span aria-hidden="true">×</span>{words.product.closeShort}</button>
          <ProductView key={flight.product.id} product={flight.product} skus={view} missing={missing} onSelect={select} auto arrived={flight.phase === 'open'}
            flight={picture} placeholder={flight.pictures} heading="h2" />
        </dialog>
      )}
      <Outlet />
    </>
  )
}
