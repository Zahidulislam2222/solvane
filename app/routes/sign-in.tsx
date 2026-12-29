import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router'
import { SignInForm } from '../features/account/sign-in-form'
import { useMe } from '../lib/me'
import { langOf } from '../lib/meta'
import { pageMetaOf, takeReturn, usePages } from '../lib/pages'
import { useShop } from '../lib/shop'
import '../ui/pages-more.css'
import type { Route } from './+types/sign-in'

export const meta = ({ params }: Route.MetaArgs) => pageMetaOf(langOf(params), '/sign-in', 'signIn')

export default function SignIn() {
  const { language } = useShop()
  const t = usePages().signIn
  const navigate = useNavigate()
  const me = useMe()
  const signedIn = Boolean(me)
  // Signed in already, or just now.
  useEffect(() => { if (signedIn) void navigate(takeReturn(`/${language}/account`), { replace: true }) }, [signedIn, language, navigate])
  return (
    <main id="content" className="page narrow">
      <h1>{t.title}</h1>
      <SignInForm onDone={() => undefined} />
      <div className="stack is-tight">
        <p><Link to={`/${language}/forgot`}>{t.forgot}</Link></p>
        <p>{t.new} <Link to={`/${language}/sign-up`}>{t.create}</Link></p>
        <p className="quiet">{t.guest}</p>
      </div>
    </main>
  )
}
