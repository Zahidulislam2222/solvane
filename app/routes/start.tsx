import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { pageMeta } from '../lib/meta'

export const meta = () => pageMeta('en', '', 'home')

/** The live site sends "/" to a language before this page is ever seen (public/_redirects). */
export default function Start() {
  const navigate = useNavigate()
  useEffect(() => {
    void navigate(navigator.language.startsWith('fr') ? '/fr' : '/en', { replace: true })
  }, [navigate])
  return <main className="page narrow"><h1>Solvane</h1><p><a href="/en">English</a> <a href="/fr" lang="fr">Français</a></p></main>
}
