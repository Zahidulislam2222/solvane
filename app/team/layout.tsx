import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { WORDS } from '../../content/ui'
import { SignInForm } from '../features/account/sign-in-form'
import { TwoStep } from '../features/account/security'
import { applyLive, useLive } from '../lib/live'
import { askMeAgain, setMe, signOut, useMe, useMeFailed, type Self } from '../lib/me'
import { ShopContext } from '../lib/shop'
import { ApiError, ask } from '../lib/api'
import { useAction } from '../ui/form'
import '../ui/pages-more.css'
import '../ui/team.css'
import { Problem, team, teamMeta } from './kit'
import { TeamContext, type Today } from './context'

export const meta = () => teamMeta('Team')

const nothing = () => undefined
/** The panel for staff and owners. English only. What someone may do is decided by the server; the menu only hides what would be refused. */
export default function TeamLayout() {
  const version = useLive()
  const me = useMe()
  const failed = useMeFailed()
  const { pathname } = useLocation()
  const [today, setToday] = useState<Today | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [lock, setLock] = useState(false)
  const [menu, setMenu] = useState(false)
  const leave = useAction()
  const shop = useMemo(() => ({ language: 'en' as const, words: WORDS.en, openCart: nothing, say: nothing, version }), [version])
  const inside = Boolean(me && me.role !== 'customer')
  const twoStep = me?.twoStep
  const locked = useRef(lock)
  locked.current = lock
  /** The recovery codes are on the screen, or on their way. They are shown only once. */
  const codes = useRef(false)
  const onCodes = useCallback((there: boolean) => { codes.current = there }, [])
  const refresh = useCallback(async () => {
    try {
      const news = await team<Today>('/today')
      if (locked.current) {
        // The shop lets this person in again: the second step is on, perhaps from another tab, or the rule was taken back.
        const { me: fresh } = await ask<{ me: Self | null }>('/account')
        // The page opens only when nobody is still writing codes down.
        if (codes.current) return
        setMe(fresh)
      }
      setToday(news)
      setLock(false)
      setProblem(null)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'two-step-needed') setLock(true)
      else setProblem(e instanceof ApiError ? e.code : 'closed')
    }
  }, [])
  // Refused while the page is locked, so it is asked again when the lock opens.
  useEffect(() => { if (inside && !lock) void team<Parameters<typeof applyLive>[0]>('/shop').then(applyLive, nothing) }, [inside, lock])
  useEffect(() => {
    if (!inside) { setToday(null); return }
    const again = setInterval(() => { if (!document.hidden) void refresh() }, 60_000)
    return () => clearInterval(again)
  }, [inside, refresh])
  // On every page, and when the second step was just turned on.
  useEffect(() => { setMenu(false); if (inside) void refresh() }, [pathname, inside, twoStep, refresh])
  useEffect(() => { document.documentElement.dataset.ready = 'yes' }, [])
  const value = useMemo(() => (me ? { me, today, problem, refresh } : null), [me, today, problem, refresh])

  if (!inside || !value) {
    return (
      <ShopContext value={shop}>
        <main id="content" className="page narrow">
          <p><a className="wordmark" href="/en">Solvane</a></p>
          <h1>Team</h1>
          {me === undefined ? (failed ? <><p role="alert" className="notice is-bad">The shop did not answer.</p><p><button type="button" className="button" onClick={askMeAgain}>Try again</button></p></> : <p role="status">One moment</p>) : me
            ? <><p className="notice">You are signed in as a customer ({me.email}). The team panel needs a team account.</p><p><button type="button" className="button" onClick={() => void leave.run(signOut)}>Sign in with another account</button></p><Problem code={leave.error} /></>
            : <><p>For the people who run this shop.</p><SignInForm onDone={nothing} /><p><a href="/en/forgot">Forgot your password?</a></p></>}
        </main>
      </ShopContext>
    )
  }
  const owner = value.me.role === 'owner'
  const item = (to: string, text: string, count = 0) => <NavLink to={`/staff${to}`} end>{text}{count > 0 && <b aria-label={`${count} waiting`}>{count}</b>}</NavLink>
  return (
    <ShopContext value={shop}>
      <TeamContext value={value}>
        <a className="skip" href="#content">Skip to content</a>
        <div className="team">
          <header className="team-side no-print">
            <div className="team-top"><NavLink className="wordmark" to="/staff">Solvane</NavLink>
              <button type="button" className="button is-quiet team-menu" aria-expanded={menu} aria-controls="team-nav" onClick={() => setMenu(!menu)}>Menu</button></div>
            <nav id="team-nav" className={menu ? 'is-open' : ''} aria-label="Team panel">
              {!lock && (<>
                <p>Every day</p>
                {item('', 'Today')}{item('/orders', 'Orders', (today?.toPrepare ?? 0) + (today?.toShip ?? 0) + (today?.urgent ?? 0))}{item('/returns', 'Returns', today?.returns)}{item('/stock', 'Stock')}
                {item('/messages', 'Messages', today?.messages)}{item('/reviews', 'Reviews', today?.reviews)}{item('/customers', 'Customers')}
                {owner && (<><p>Owner</p>{item('/products', 'Products and prices')}{item('/offers', 'Offers and codes')}{item('/reports', 'Reports')}{item('/people', 'Team')}{item('/settings', 'Settings')}{item('/activity', 'Activity')}</>)}
              </>)}
              <p>{value.me.name}, {owner ? 'owner' : 'staff'}</p>
              {!lock && item('/me', 'My sign-in')}<a href="/en">See the shop</a>
              <button type="button" className="plain" onClick={() => void leave.run(signOut)}>Sign out</button><Problem code={leave.error} />
            </nav>
          </header>
          {lock ? (
            <main id="content" className="team-page"><h1>One step before you go on</h1>
              <p className="notice">The owner asks everyone in the team to use two-step sign-in. Turn it on below. It takes about a minute.</p><TwoStep me={value.me} onCodes={onCodes} /></main>
          ) : <Outlet />}
        </div>
      </TeamContext>
    </ShopContext>
  )
}
