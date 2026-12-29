import type { ReactNode } from 'react'
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration, useParams, useRouteError } from 'react-router'
import tokens from '../design/tokens.json'
import { WORDS } from '../content/ui'
import { isLanguage } from '../shared/paths'
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css'
import './ui/tokens.css'
import './ui/base.css'
import './ui/wall.css'
import './ui/product.css'
import './ui/pages.css'

export function Layout({ children }: { children: ReactNode }) {
  const { lang } = useParams()
  return (
    <html lang={isLanguage(lang) ? (lang === 'fr' ? 'fr-CA' : 'en-CA') : 'en-CA'}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content={tokens.color.wall} />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

export default function Root() {
  return <Outlet />
}

export function ErrorBoundary() {
  const error = useRouteError()
  const { lang } = useParams()
  const words = WORDS[isLanguage(lang) ? lang : 'en']
  const lost = isRouteErrorResponse(error) && error.status === 404
  return (
    <main className="page narrow">
      <h1>{lost ? words.lost.title : words.crash.title}</h1>
      <p>{lost
        ? <a className="button" href={`/${isLanguage(lang) ? lang : 'en'}`}>{words.lost.action}</a>
        : <button type="button" className="button" onClick={() => window.location.reload()}>{words.crash.action}</button>}</p>
    </main>
  )
}
