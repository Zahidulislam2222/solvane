import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { ApiError } from '../lib/api'
import { usePages } from '../lib/pages'
import { SHORTEST } from '../lib/password'

type Common = { id: string; label: string; hint?: string; problem?: string | null; optional?: boolean }
const about = (id: string, hint?: string, problem?: string | null) => [hint && `${id}-hint`, problem && `${id}-problem`].filter(Boolean).join(' ') || undefined
function Around({ id, label, hint, problem, optional, children }: Common & { children: ReactNode }) {
  const { form } = usePages()
  return (
    <div className="field"><label htmlFor={id}>{label}{optional && <span className="quiet"> ({form.optional})</span>}</label>
      {hint && <span id={`${id}-hint`} className="quiet">{hint}</span>}
      {children}
      {problem && <p id={`${id}-problem`} className="problem">{problem}</p>}
    </div>
  )
}
/** One labelled box. The hint and the problem are read together with it. */
export function Field({ label, hint, problem, optional, ...input }: Common & Omit<InputHTMLAttributes<HTMLInputElement>, 'id'>) {
  return <Around {...{ id: input.id, label, hint, problem, optional }}><input {...input} aria-describedby={about(input.id, hint, problem)} aria-invalid={Boolean(problem)} /></Around>
}
export function TextField({ label, hint, problem, optional, ...input }: Common & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'>) {
  return <Around {...{ id: input.id, label, hint, problem, optional }}><textarea rows={5} maxLength={2000} {...input} aria-describedby={about(input.id, hint, problem)} aria-invalid={Boolean(problem)} /></Around>
}
export function PasswordField({ id, label, value, onChange, isNew = false, hint, problem }: Common & { value: string; onChange: (v: string) => void; isNew?: boolean }) {
  const { form } = usePages()
  const [open, setOpen] = useState(false)
  return (
    <Around {...{ id, label, hint: hint ?? (isNew ? form.passwordHint : undefined), problem }}>
      <span className="password">
        <input id={id} type={open ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={isNew ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false}
          minLength={isNew ? SHORTEST : undefined} maxLength={200} aria-describedby={about(id, hint ?? (isNew ? 'x' : undefined), problem)} aria-invalid={Boolean(problem)} />
        <button type="button" className="plain" onClick={() => setOpen(!open)} aria-label={open ? form.hideLabel : form.showLabel}>{open ? form.hide : form.show}</button>
      </span>
    </Around>
  )
}

export type Problems = Record<string, string | null | undefined | false>
/** The first box with a problem gets the focus. True when there is one. */
export function stopAt(problems: Problems) {
  const first = Object.entries(problems).find(([, p]) => p)
  if (first) requestAnimationFrame(() => document.getElementById(first[0])?.focus())
  return Boolean(first)
}

/** Runs one request at a time and keeps its problem as a word the page can look up. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)
  const here = useRef(true)
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  const run = async (work: () => Promise<unknown>) => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
      return true
    } catch (e) {
      if (here.current) setError(e instanceof ApiError ? e.code : 'closed')
      return false
    } finally {
      running.current = false
      if (here.current) setBusy(false)
    }
  }
  return { busy, error, setError, run }
}
export function Trouble({ code }: { code: string | null }) {
  const { errors } = usePages()
  return <div role="alert">{code && <p className="notice is-bad">{errors[code] ?? errors.closed}</p>}</div>
}

/** Asks once more before something that cannot be taken back. */
export function Sure({ open, title, text, yes, no, busy, onYes, onNo, children }: {
  open: boolean; title: string; text?: string; yes: string; no: string; busy?: boolean; onYes: () => void; onNo: () => void; children?: ReactNode
}) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (open && !box.current?.open) box.current?.showModal()
    if (!open && box.current?.open) box.current.close()
  }, [open])
  return (
    <dialog ref={box} className="sure" aria-labelledby="sure-title" onClose={onNo}>
      {open && (<>
        <h2 id="sure-title">{title}</h2>{text && <p>{text}</p>}{children}
        <div className="row"><button type="button" className="button is-quiet" onClick={onNo}>{no}</button><button type="button" className="button" disabled={busy} onClick={onYes}>{yes}</button></div>
      </>)}
    </dialog>
  )
}
