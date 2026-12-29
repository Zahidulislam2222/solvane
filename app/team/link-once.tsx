import { useState } from 'react'

/** Without an email service, the link is handed over by a person. It is a key: shown once, here. */
export function LinkOnce({ link, name }: { link: string; name: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="notice" role="status"><p><strong>Link for {name}.</strong> Whoever opens it can choose the password. Give it only to that person, for example by phone message. It works once and is not shown again.</p>
      <p><code className="link-once">{link}</code></p>
      <p><button type="button" className="button is-quiet" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => undefined)}>{copied ? 'Copied' : 'Copy the link'}</button></p></div>
  )
}
